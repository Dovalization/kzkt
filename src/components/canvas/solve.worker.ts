import { solve } from "kzkt/simulation/solver";

import { components } from "./registry";

import type { SolveInput, SolveResult } from "kzkt/simulation/output";

/**
 * The solve, off the main thread.
 *
 * `solve()` is pure — no DOM, no store, no clock — so this is the whole of the
 * worker: a request in, the same answer out that the main thread would have
 * computed, against the same bundled registry. A Worker is a thread rather
 * than a server, so the design never leaves the browser (invariant 12).
 *
 * `id` is the caller's sequence number, echoed back so a reply that lands
 * after a newer request was posted can be told from the one being waited on.
 * `solution-provider.tsx` is the one caller and owns the sequence.
 */
export interface SolveRequest {
  id: number;
  input: SolveInput;
}

export interface SolveReply {
  id: number;
  result: SolveResult;
}

addEventListener("message", (event: MessageEvent<SolveRequest>) => {
  const { id, input } = event.data;
  postMessage({ id, result: solve(input, { components }) } satisfies SolveReply);
});
