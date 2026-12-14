import { solve } from "kzkt/simulation/solver";
import { type RungSummary, summariseRung } from "kzkt/simulation/traffic-sweep";

import { components } from "./registry";

import type { SolveInput, SolveResult } from "kzkt/simulation/output";
import type { SolveStart } from "kzkt/simulation/solver/graph";

/**
 * What crosses the worker boundary, and what the worker does with it.
 *
 * Three kinds of question: the live answer the board draws, one rung of the
 * ladder headroom asks for, and the system totals a fix preview compares at a
 * higher traffic. A rung replies with the summary the ladder reads, not the
 * whole solve. `planLadder` puts the rungs back together, on the main thread, so
 * the reading is the same whether one thread or a pool solved them (ADR-045).
 *
 * `answer` is here rather than in the worker file so the stand-in a test plays
 * the worker with replies with exactly what the worker would: the worker is
 * `postMessage(answer(request))` and nothing else.
 */
export type SolveAsk =
  | { kind: "solve"; input: SolveInput }
  | { kind: "rung"; input: SolveInput; from: SolveStart }
  | { kind: "system"; input: SolveInput };

export type SolveAnswer =
  | { kind: "solve"; result: SolveResult }
  | { kind: "rung"; summary: RungSummary }
  | { kind: "system"; system: SolveResult["system"]; status: SolveResult["status"] };

/**
 * `id` is the caller's sequence number, echoed back so a reply that lands
 * after a newer request was posted can be told from the one being waited on.
 */
export type SolveRequest = SolveAsk & { id: number };
export type SolveReply = SolveAnswer & { id: number };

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
  }
};
