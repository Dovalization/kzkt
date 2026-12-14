"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  buildLadderKey,
  type LadderInput,
  type LadderReading,
  type LadderSolve,
  planLadder,
  type RungSummary,
} from "kzkt/simulation/traffic-sweep";

import { describeWorkerError } from "./describe-worker-error";

import type { SolveReply } from "./solve-protocol";

/**
 * The headroom ladder, solved a batch at a time on a pool of workers (ADR-045).
 *
 * `planLadder` says which solves come next. Each solve goes to the first idle
 * worker, and the next batch is planned when the last reply of this one lands.
 * Each ladder has a generation: a new input drops the queue of the old one, and
 * a reply to an old generation is read as nothing, except that its worker is
 * idle again. The last reading is held until the next one is whole, so an edit
 * never flickers back to the ask.
 *
 * Wherever there is no `Worker`, `isInline` is true from the first render and
 * `ask` does nothing, so the caller reads the ladder on its own thread. A worker
 * that fails flips to the same path AND writes to the console, for the reason
 * `use-solve-worker.ts` gives.
 */

/** `false` on the server and in jsdom, where every answer is computed inline. */
const isWorkerAvailable = typeof Worker !== "undefined";

/** Above four, the slowest rung sets the time. One core stays free for the board, one for the live answer. */
const poolSize = (): number => Math.min(4, Math.max(1, navigator.hardwareConcurrency - 2));

export interface LadderPool {
  /** Answers come from the main thread instead: no Worker here, or one that failed. */
  isInline: boolean;
  /** The last whole reading, with the input it answers. */
  latest: { asked: LadderInput; reading: LadderReading } | undefined;
  /** Start a ladder for this input, dropping any ladder still running. Nothing, while inline. */
  ask: (input: LadderInput) => void;
}

/**
 * The pool and the ladder it is solving. Mutated in place from the reply
 * handler and `ask`: the const-owned object the immutable-flow rule asks a
 * genuine mutation to sit behind.
 */
interface Pool {
  idle: Worker[];
  queue: LadderSolve[];
  inFlight: Map<number, { generation: number; solve: LadderSolve }>;
  generation: number;
  input: LadderInput | undefined;
  known: Map<string, RungSummary>;
  nextId: number;
  onReading: (asked: LadderInput, reading: LadderReading) => void;
}

const dispatch = (pool: Pool): void => {
  const { input } = pool;
  if (input === undefined) return;

  while (pool.idle.length > 0 && pool.queue.length > 0) {
    const worker = pool.idle.pop();
    const solve = pool.queue.shift();
    if (worker === undefined || solve === undefined) return;

    const id = pool.nextId;
    pool.nextId += 1;
    pool.inFlight.set(id, { generation: pool.generation, solve });
    worker.postMessage({
      id,
      kind: "rung",
      input: { ...input, trafficFactor: solve.trafficFactor },
      from: solve.from,
    });
  }
};

/** Send what is queued; when this batch is all back, plan the next one or read the ladder. */
const advance = (pool: Pool): void => {
  const { input } = pool;
  if (input === undefined) return;

  const isBatchOpen =
    pool.queue.length > 0 ||
    [...pool.inFlight.values()].some((each) => each.generation === pool.generation);
  if (isBatchOpen) {
    dispatch(pool);
    return;
  }

  const step = planLadder(pool.known);
  if (step.kind === "read") {
    pool.input = undefined;
    pool.onReading(input, step.reading);
    return;
  }
  pool.queue = step.solves;
  dispatch(pool);
};

export function useLadderPool(enabled: boolean): LadderPool {
  const [isInline, setIsInline] = useState(!isWorkerAvailable);
  const [latest, setLatest] = useState<LadderPool["latest"]>(undefined);
  const poolRef = useRef<Pool | undefined>(undefined);

  useEffect(() => {
    if (isInline || !enabled) return;

    const workers = [...Array(poolSize()).keys()].map(
      () => new Worker(new URL("./solve.worker.ts", import.meta.url), { type: "module" }),
    );
    const pool: Pool = {
      idle: [...workers],
      queue: [],
      inFlight: new Map(),
      generation: 0,
      input: undefined,
      known: new Map(),
      nextId: 0,
      onReading: (asked, reading) => {
        setLatest({ asked, reading });
      },
    };
    poolRef.current = pool;

    workers.forEach((worker) => {
      worker.onmessage = (event: MessageEvent<SolveReply>) => {
        const answered = pool.inFlight.get(event.data.id);
        pool.inFlight.delete(event.data.id);
        pool.idle.push(worker);

        const isCurrent = answered !== undefined && answered.generation === pool.generation;
        if (isCurrent && event.data.kind === "rung") {
          pool.known.set(buildLadderKey(answered.solve), event.data.summary);
        }
        advance(pool);
      };
      worker.onerror = (event) => {
        console.error(
          "A ladder worker failed; solving the ladder on the main thread instead.",
          describeWorkerError(event),
        );
        setIsInline(true);
      };
    });

    return () => {
      workers.forEach((worker) => {
        worker.terminate();
      });
      poolRef.current = undefined;
    };
  }, [enabled, isInline]);

  const ask = useCallback((input: LadderInput) => {
    const pool = poolRef.current;
    if (!pool) return;

    pool.generation += 1;
    pool.input = input;
    pool.known = new Map();
    pool.queue = [];
    advance(pool);
  }, []);

  return { isInline, latest, ask };
}
