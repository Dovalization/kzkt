"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { describeWorkerError } from "./describe-worker-error";

import type { SolveAnswer, SolveAsk, SolveReply } from "./solve-protocol";

/**
 * One worker, one question at a time, and the last answer held.
 *
 * The protocol every caller gets for free: a sequence id per request, a reply
 * to a request that was superseded dropped, and at most one question queued
 * while one is in flight — so a fast slider never piles up solves. `latest`
 * is held until the next answer lands, whatever has been asked since; a caller
 * that wants to know whether it is current compares `latest.asked` to what it
 * would ask now.
 *
 * Wherever there is no `Worker` — the server, jsdom — `isInline` is true from
 * the first render and `ask` does nothing, so the caller computes its own
 * answer where it always did. A worker that fails to load flips to the same
 * path AND writes to the console, because a board frozen on its first answer
 * with nothing to read is the failure this repository has been bitten by
 * before.
 *
 * The live answer has this worker to itself, deliberately: the headroom
 * ladder runs on a pool of its own (`use-ladder-pool.ts`), so no ladder sits
 * in front of the live answer.
 */

/** `false` on the server and in jsdom, where every answer is computed inline. */
const isWorkerAvailable = typeof Worker !== "undefined";

export interface Latest {
  asked: SolveAsk;
  answer: SolveAnswer;
}

export interface SolveWorker {
  /** Answers come from the main thread instead: no Worker here, or one that failed. */
  isInline: boolean;
  /** The last reply to land, with the question it answers. */
  latest: Latest | undefined;
  /** Post now, or queue behind the request in flight. Nothing, while inline. */
  ask: (asked: SolveAsk) => void;
}

/**
 * What is on the wire: the request being answered, and the one waiting behind
 * it. Mutated in place from the reply handler and `ask`, which is the
 * const-owned object the immutable-flow rule asks a genuine mutation to sit
 * behind.
 */
interface Line {
  worker: Worker;
  inFlight: { id: number; asked: SolveAsk } | undefined;
  pending: SolveAsk | undefined;
  nextId: number;
}

const post = (line: Line, asked: SolveAsk): void => {
  const id = line.nextId;
  line.nextId += 1;
  line.inFlight = { id, asked };
  line.worker.postMessage({ ...asked, id });
};

export function useSolveWorker(enabled: boolean): SolveWorker {
  const [isInline, setIsInline] = useState(!isWorkerAvailable);
  const [latest, setLatest] = useState<Latest | undefined>(undefined);
  const line = useRef<Line | undefined>(undefined);

  useEffect(() => {
    if (isInline || !enabled) return;

    const worker = new Worker(new URL("./solve.worker.ts", import.meta.url), { type: "module" });
    const current: Line = { worker, inFlight: undefined, pending: undefined, nextId: 0 };
    line.current = current;

    worker.onmessage = (event: MessageEvent<SolveReply>) => {
      const answered = current.inFlight;
      if (!answered || answered.id !== event.data.id) return;

      current.inFlight = undefined;
      setLatest({ asked: answered.asked, answer: event.data });

      if (current.pending) {
        post(current, current.pending);
        current.pending = undefined;
      }
    };
    worker.onerror = (event) => {
      console.error(
        "The solve worker failed; solving on the main thread instead.",
        describeWorkerError(event),
      );
      setIsInline(true);
    };

    return () => {
      worker.terminate();
      line.current = undefined;
    };
  }, [enabled, isInline]);

  const ask = useCallback((asked: SolveAsk) => {
    const current = line.current;
    if (!current) return;

    if (current.inFlight) current.pending = asked;
    else post(current, asked);
  }, []);

  return { isInline, latest, ask };
}
