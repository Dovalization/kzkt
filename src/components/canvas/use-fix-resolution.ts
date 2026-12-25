"use client";

import { useEffect, useMemo, useState } from "react";

import { cancelWorker } from "./cancel-worker";
import { describeWorkerError } from "./describe-worker-error";
import { type FixAsk, type FixResolution, resolveFixAsk } from "./solve-protocol";

import type { SolveReply, SolveRequest } from "./solve-protocol";

export type FixWork =
  { kind: "none" } | { kind: "working" } | { kind: "resolved"; resolution: FixResolution };

const isWorkerAvailable = typeof Worker !== "undefined";

/**
 * Resolves a rule's fix on a worker of its own, because a timeout fix solves the whole design at
 * 8× and a capacity fix searches with solves. The worker lives as long as the ask, so closing the
 * dialog or asking again drops a late reply with its worker.
 */
export function useFixResolution(ask: FixAsk | undefined): FixWork {
  const [answered, setAnswered] = useState<{ ask: FixAsk; resolution: FixResolution } | undefined>(
    undefined,
  );
  const inlineResolution = useMemo(
    () => (isWorkerAvailable || !ask ? undefined : resolveFixAsk(ask)),
    [ask],
  );

  useEffect(() => {
    if (!isWorkerAvailable || !ask) return;

    const worker = new Worker(new URL("./solve.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<SolveReply>) => {
      if (event.data.kind !== "fix") return;
      setAnswered({ ask, resolution: event.data.resolution });
    };
    worker.onerror = (event) => {
      console.error(
        "The fix worker failed; working out the fix on the main thread instead.",
        describeWorkerError(event),
      );
      setAnswered({ ask, resolution: resolveFixAsk(ask) });
    };
    const message: SolveRequest = { ...ask, id: 0 };
    worker.postMessage(message);

    return () => {
      cancelWorker(worker);
    };
  }, [ask]);

  const isAnswered = answered !== undefined && answered.ask === ask;
  const resolution = inlineResolution ?? (isAnswered ? answered.resolution : undefined);
  // One object for one answer: the preview is memoised on it, and a new preview restarts the
  // check above the slider.
  return useMemo((): FixWork => {
    if (!ask) return { kind: "none" };
    return resolution ? { kind: "resolved", resolution } : { kind: "working" };
  }, [ask, resolution]);
}
