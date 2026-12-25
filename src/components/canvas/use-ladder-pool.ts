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

import { cancelWorker } from "./cancel-worker";
import { describeWorkerError } from "./describe-worker-error";

import type { SolveReply } from "./solve-protocol";

/** The headroom ladder, solved a batch at a time on a pool of workers (ADR-045). */

/** `false` on the server and in jsdom, where every answer is computed inline. */
const isWorkerAvailable = typeof Worker !== "undefined";

/** Above four, the slowest rung sets the time. One core stays free for the board, one for the live answer. */
const poolSize = (): number => Math.min(4, Math.max(1, navigator.hardwareConcurrency - 2));

/**
 * How long a solve of a superseded ladder may run on before its worker is ended and replaced. A
 * solve cannot be stopped from outside its worker, and one solve can take seconds, so without a
 * limit a new ladder waits behind work nobody reads. A new worker costs less than that wait.
 */
const STALE_SOLVE_LIMIT_MS = 250;

export interface LadderPool {
  /** Answers come from the main thread instead: no Worker here, or one that failed. */
  isInline: boolean;
  /** The last whole reading, with the input it answers. */
  latest: { asked: LadderInput; reading: LadderReading } | undefined;
  /** The solves of the newest ladder that are back, by `buildLadderKey`, with the input they answer. */
  finished: { asked: LadderInput; known: ReadonlyMap<string, RungSummary> } | undefined;
  /** Start a ladder for this input, dropping any ladder still running. Nothing, while inline. */
  ask: (input: LadderInput) => void;
}

/**
 * The pool and the ladder it is solving. Mutated in place from the reply
 * handler and `ask`: the const-owned object the immutable-flow rule asks a
 * genuine mutation to sit behind.
 */
interface Pool {
  workers: Set<Worker>;
  idle: Worker[];
  queue: LadderSolve[];
  inFlight: Map<number, InFlightSolve>;
  retirements: Set<ReturnType<typeof setTimeout>>;
  startWorker: () => Worker;
  generation: number;
  input: LadderInput | undefined;
  known: Map<string, RungSummary>;
  nextId: number;
  onReading: (asked: LadderInput, reading: LadderReading) => void;
  onSolve: (asked: LadderInput, known: ReadonlyMap<string, RungSummary>) => void;
}

interface InFlightSolve {
  generation: number;
  solve: LadderSolve;
  worker: Worker;
  isRetiring: boolean;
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
    pool.inFlight.set(id, { generation: pool.generation, solve, worker, isRetiring: false });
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

/** End and replace each worker whose superseded solve is still running when its limit is up. */
const requestStaleWorkerReplacements = (pool: Pool): void => {
  pool.inFlight.forEach((entry, id) => {
    if (entry.generation === pool.generation || entry.isRetiring) return;
    entry.isRetiring = true;
    const retirement = setTimeout(() => {
      pool.retirements.delete(retirement);
      if (pool.inFlight.get(id) !== entry) return;
      pool.inFlight.delete(id);
      cancelWorker(entry.worker);
      pool.workers.delete(entry.worker);
      pool.idle.push(pool.startWorker());
      advance(pool);
    }, STALE_SOLVE_LIMIT_MS);
    pool.retirements.add(retirement);
  });
};

export function useLadderPool(enabled: boolean): LadderPool {
  const [isInline, setIsInline] = useState(!isWorkerAvailable);
  const [latest, setLatest] = useState<LadderPool["latest"]>(undefined);
  const [finished, setFinished] = useState<LadderPool["finished"]>(undefined);
  const poolRef = useRef<Pool | undefined>(undefined);

  useEffect(() => {
    if (isInline || !enabled) return;

    const pool: Pool = {
      workers: new Set(),
      idle: [],
      queue: [],
      retirements: new Set(),
      startWorker: () => startWorker(),
      inFlight: new Map(),
      generation: 0,
      input: undefined,
      known: new Map(),
      nextId: 0,
      onReading: (asked, reading) => {
        setLatest({ asked, reading });
      },
      onSolve: (asked, known) => {
        setFinished({ asked, known });
      },
    };
    poolRef.current = pool;

    const startWorker = (): Worker => {
      const worker = new Worker(new URL("./solve.worker.ts", import.meta.url), { type: "module" });
      pool.workers.add(worker);
      worker.onmessage = (event: MessageEvent<SolveReply>) => {
        const answered = pool.inFlight.get(event.data.id);
        pool.inFlight.delete(event.data.id);
        pool.idle.push(worker);

        const isCurrent = answered !== undefined && answered.generation === pool.generation;
        const isCurrentRung = isCurrent && event.data.kind === "rung";
        if (isCurrentRung && pool.input !== undefined) {
          pool.known.set(buildLadderKey(answered.solve), event.data.summary);
          pool.onSolve(pool.input, new Map(pool.known));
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
      return worker;
    };
    pool.idle = [...Array(poolSize()).keys()].map(() => startWorker());

    return () => {
      pool.retirements.forEach((retirement) => {
        clearTimeout(retirement);
      });
      pool.workers.forEach(cancelWorker);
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
    pool.onSolve(input, new Map());
    requestStaleWorkerReplacements(pool);
    advance(pool);
  }, []);

  return { isInline, latest, finished, ask };
}
