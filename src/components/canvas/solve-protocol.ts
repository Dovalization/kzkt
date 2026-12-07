import { solve } from "kzkt/simulation/solver";
import { type LadderInput, type LadderReading, readLadder } from "kzkt/simulation/traffic-sweep";

import { components } from "./registry";

import type { SolveInput, SolveResult } from "kzkt/simulation/output";

/**
 * What crosses the worker boundary, and what the worker does with it.
 *
 * Two kinds of question, one thread: the live answer the board draws, and the
 * ladder headroom asks for. The ladder is one request rather than one per solve
 * because its answer — which node gives way first, at which step, and up to
 * which step the design recovers from a storm — is a fact about the whole
 * ladder, and a reply per solve would make the caller reassemble it.
 *
 * `answer` is here rather than in the worker file so the stand-in a test plays
 * the worker with replies with exactly what the worker would: the worker is
 * `postMessage(answer(request))` and nothing else.
 */
export type SolveAsk =
  { kind: "solve"; input: SolveInput } | { kind: "ladder"; input: LadderInput };

export type SolveAnswer =
  { kind: "solve"; result: SolveResult } | { kind: "ladder"; reading: LadderReading };

/**
 * `id` is the caller's sequence number, echoed back so a reply that lands
 * after a newer request was posted can be told from the one being waited on.
 */
export type SolveRequest = SolveAsk & { id: number };
export type SolveReply = SolveAnswer & { id: number };

export const answer = (request: SolveRequest): SolveReply =>
  request.kind === "solve"
    ? { id: request.id, kind: "solve", result: solve(request.input, { components }) }
    : {
        id: request.id,
        kind: "ladder",
        reading: readLadder(request.input, components),
      };
