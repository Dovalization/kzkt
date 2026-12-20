"use client";

import { useEffect, useMemo, useState } from "react";

import { findBlastRadius } from "kzkt/simulation/blast-radius";
import { buildLadderInputKey } from "kzkt/simulation/solver";

import { components } from "../registry";
import { useSolution, useSolveInput } from "../solution-provider";
import { useSolveWorker } from "../use-solve-worker";

import type { ImpactAsk } from "../solve-protocol";
import type { SolveComparison } from "kzkt/simulation/solve-diff";

/** `ladderKey` is the key of the ladder of the same design, so a card can tell an edit from a selection. */
export type BlastRadiusWork =
  | { kind: "none" }
  | { kind: "working"; ladderKey: string }
  | { kind: "answered"; ladderKey: string; comparison: SolveComparison };

/**
 * The design with one node stopped, solved on a worker of its own so the live answer and the
 * ladder never wait behind it. A move or a name keeps the ask it had, so it asks for no solve.
 * With no node, which is a node with no capacity to stop, it asks nothing and makes no worker.
 */
export function useBlastRadius(nodeId: string | undefined): BlastRadiusWork {
  const input = useSolveInput();
  const baseline = useSolution();

  const solvedAsk = useMemo<ImpactAsk | undefined>(
    () => (nodeId === undefined ? undefined : { kind: "impact", input, nodeId, baseline }),
    [input, nodeId, baseline],
  );
  const ladderKey = useMemo(() => buildLadderInputKey(input, components), [input]);
  const solvedKey = `${ladderKey} ${input.trafficFactor} ${String(nodeId)}`;
  const [held, setHeld] = useState({ key: solvedKey, ask: solvedAsk });
  if (held.key !== solvedKey) setHeld({ key: solvedKey, ask: solvedAsk });
  const ask = held.key === solvedKey ? held.ask : solvedAsk;

  const worker = useSolveWorker(ask !== undefined);
  const { isInline, ask: post } = worker;
  const inlineComparison = useMemo(
    () =>
      ask && isInline
        ? findBlastRadius(ask.input, ask.nodeId, ask.baseline, components)
        : undefined,
    [isInline, ask],
  );

  useEffect(() => {
    if (ask && !isInline) post(ask);
  }, [isInline, post, ask]);

  const latestAnswer = ask && worker.latest?.asked === ask ? worker.latest.answer : undefined;
  const workerComparison = latestAnswer?.kind === "impact" ? latestAnswer.comparison : undefined;
  const comparison = inlineComparison ?? workerComparison;

  return useMemo((): BlastRadiusWork => {
    if (!ask) return { kind: "none" };
    return comparison
      ? { kind: "answered", ladderKey, comparison }
      : { kind: "working", ladderKey };
  }, [ask, comparison, ladderKey]);
}
