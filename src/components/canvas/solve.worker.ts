import { answer, type SolveRequest } from "./solve-protocol";

/**
 * The solve, off the main thread.
 *
 * `solve()` is pure — no DOM, no store, no clock — so this is the whole of the
 * worker: a request in, the same answer out that the main thread would have
 * computed, against the same bundled registry. A Worker is a thread rather
 * than a server, so the design never leaves the browser (invariant 12).
 * `use-solve-worker.ts` is the one place that creates one.
 */
addEventListener("message", (event: MessageEvent<SolveRequest>) => {
  postMessage(answer(event.data));
});
