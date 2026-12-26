"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { cancelWorker } from "./cancel-worker";
import { describeWorkerError } from "./describe-worker-error";

import type { SolveAnswer, SolveAsk, SolveReply } from "./solve-protocol";

/**
 * One worker, one question at a time, and the last answer held (`CLAUDE.md`, Stack). Each caller has a
 * worker of its own, deliberately, so no second question sits in front of the live answer.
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
      cancelWorker(worker);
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
