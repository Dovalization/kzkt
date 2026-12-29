import { FixUnreachable, resolveFixForIssue } from "kzkt/design/fix";
import { findBlastRadius } from "kzkt/simulation/blast-radius";
import { findRefusingWithoutCaches } from "kzkt/simulation/rules/empty-caches";
import { solveWithRetryStorm } from "kzkt/simulation/solver";
import { type RungSummary, solveRung } from "kzkt/simulation/traffic-sweep";

import { components } from "./registry";

import type { FixUnreachableReason } from "kzkt/design/fix";
import type { RemainingFailure } from "kzkt/design/fix-proof";
import type { Command } from "kzkt/design/history";
import type { ChangeRule } from "kzkt/registry/rule";
import type { IssueSubject, SolveInput, SolveResult } from "kzkt/simulation/output";
import type { SolveComparison } from "kzkt/simulation/solve-diff";
import type { SolveStart } from "kzkt/simulation/solver/graph";

/**
 * What crosses the worker boundary, and what the worker does with it. `answer` is here rather than in the
 * worker file so the stand-in a test plays the worker with replies with exactly what the worker would.
 */
export interface FixAsk {
  kind: "fix";
  rule: ChangeRule;
  subjects: IssueSubject[];
  input: SolveInput;
  solution: SolveResult;
}

export type FixResolution =
  | { kind: "command"; command: Command; after: SolveResult }
  | {
      kind: "unreachable";
      reason: FixUnreachableReason;
      subject: IssueSubject;
      remaining?: RemainingFailure;
    };

/** `baseline` is the live answer for `input`, sent so the worker solves once rather than twice. */
export interface ImpactAsk {
  kind: "impact";
  input: SolveInput;
  nodeId: string;
  baseline: SolveResult;
}

export type SolveAsk =
  | { kind: "solve"; input: SolveInput }
  | { kind: "rung"; input: SolveInput; from: SolveStart }
  | { kind: "system"; input: SolveInput }
  | { kind: "without-caches"; input: SolveInput }
  | ImpactAsk
  | FixAsk;

export type SolveAnswer =
  | { kind: "solve"; result: SolveResult }
  | { kind: "rung"; summary: RungSummary }
  | ({ kind: "system" } & Pick<SolveResult, "system" | "status" | "retryStorm">)
  | { kind: "without-caches"; refusing: ReadonlySet<string> }
  | { kind: "impact"; comparison: SolveComparison }
  | { kind: "fix"; resolution: FixResolution };

/**
 * `id` is the caller's sequence number, echoed back so a reply that lands
 * after a newer request was posted can be told from the one being waited on.
 */
export type SolveRequest = SolveAsk & { id: number };
export type SolveReply = SolveAnswer & { id: number };

/** Any other throw is a rule authoring bug, and it still fails loudly. */
export const resolveFixAsk = (ask: FixAsk): FixResolution => {
  try {
    const { command, after } = resolveFixForIssue(
      ask.rule,
      { subjects: ask.subjects },
      ask.input.design,
      components,
      ask.solution,
      ask.input,
    );
    return { kind: "command", command, after };
  } catch (error) {
    if (error instanceof FixUnreachable) {
      const { reason, subject, remaining } = error;
      return remaining === undefined
        ? { kind: "unreachable", reason, subject }
        : { kind: "unreachable", reason, subject, remaining };
    }
    throw error;
  }
};

export const answer = (request: SolveRequest): SolveReply => {
  switch (request.kind) {
    case "solve":
      return {
        id: request.id,
        kind: "solve",
        result: solveWithRetryStorm(request.input, { components }),
      };
    case "rung":
      return {
        id: request.id,
        kind: "rung",
        summary: solveRung(request.input, components, request.from),
      };
    case "system": {
      const { system, status, retryStorm } = solveWithRetryStorm(request.input, {
        components,
        shouldCheckBurst: false,
      });
      return { id: request.id, kind: "system", system, status, retryStorm };
    }
    case "without-caches":
      return {
        id: request.id,
        kind: "without-caches",
        refusing: findRefusingWithoutCaches(request.input, components),
      };
    case "impact":
      return {
        id: request.id,
        kind: "impact",
        comparison: findBlastRadius(request.input, request.nodeId, request.baseline, components),
      };
    case "fix":
      return { id: request.id, kind: "fix", resolution: resolveFixAsk(request) };
  }
};
