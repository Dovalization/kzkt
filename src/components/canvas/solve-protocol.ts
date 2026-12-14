import { FixUnreachable, resolveFixForFinding } from "kzkt/design/fix";
import { solve } from "kzkt/simulation/solver";
import { type RungSummary, summariseRung } from "kzkt/simulation/traffic-sweep";

import { components } from "./registry";

import type { FixUnreachableReason } from "kzkt/design/fix";
import type { Command } from "kzkt/design/history";
import type { Rule } from "kzkt/registry/rule";
import type { FindingSubject, SolveInput, SolveResult } from "kzkt/simulation/output";
import type { SolveStart } from "kzkt/simulation/solver/graph";

/**
 * What crosses the worker boundary, and what the worker does with it.
 *
 * Four kinds of question: the live answer the board draws, one rung of the
 * ladder headroom asks for, the system totals a fix preview compares at a
 * higher traffic, and the command a rule's fix resolves to, which can solve the
 * design again (ADR-049). A rung replies with the summary the ladder reads, not the
 * whole solve. `planLadder` puts the rungs back together, on the main thread, so
 * the reading is the same whether one thread or a pool solved them (ADR-045).
 *
 * `answer` is here rather than in the worker file so the stand-in a test plays
 * the worker with replies with exactly what the worker would: the worker is
 * `postMessage(answer(request))` and nothing else.
 */
export interface FixAsk {
  kind: "fix";
  rule: Rule;
  subjects: FindingSubject[];
  input: SolveInput;
  solution: SolveResult;
}

/** A search that found no clearing capacity is an answer, not a failure (Phase 13). */
export type FixResolution =
  { kind: "command"; command: Command } | { kind: "unreachable"; reason: FixUnreachableReason };

export type SolveAsk =
  | { kind: "solve"; input: SolveInput }
  | { kind: "rung"; input: SolveInput; from: SolveStart }
  | { kind: "system"; input: SolveInput }
  | FixAsk;

export type SolveAnswer =
  | { kind: "solve"; result: SolveResult }
  | { kind: "rung"; summary: RungSummary }
  | { kind: "system"; system: SolveResult["system"]; status: SolveResult["status"] }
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
    const command = resolveFixForFinding(
      ask.rule,
      { subjects: ask.subjects },
      ask.input.design,
      components,
      ask.solution,
      ask.input,
    );
    return { kind: "command", command };
  } catch (error) {
    if (error instanceof FixUnreachable) return { kind: "unreachable", reason: error.reason };
    throw error;
  }
};

export const answer = (request: SolveRequest): SolveReply => {
  switch (request.kind) {
    case "solve":
      return { id: request.id, kind: "solve", result: solve(request.input, { components }) };
    case "rung":
      return {
        id: request.id,
        kind: "rung",
        summary: summariseRung(solve(request.input, { components, from: request.from })),
      };
    case "system": {
      const { system, status } = solve(request.input, { components });
      return { id: request.id, kind: "system", system, status };
    }
    case "fix":
      return { id: request.id, kind: "fix", resolution: resolveFixAsk(request) };
  }
};
