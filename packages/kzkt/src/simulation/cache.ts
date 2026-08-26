import { solve, solveKey } from "kzkt/simulation/solver";

import type { ComponentDefinition } from "kzkt/registry/component";
import type { SolveInput, SolveResult } from "kzkt/simulation/output";

/**
 * Answers already computed, kept so the history timeline does not re-derive an
 * unchanged past on every edit.
 *
 * Sound only because `solve()` is pure — same input, same output, no clock, no
 * ambient state. That is invariant 1 spending itself on something: a cache in
 * front of an impure solver is a bug generator.
 *
 * **Beside `solver/` rather than inside it, deliberately.** The solver is pure
 * and cacheless; caching is a decision about a session, it holds state, and
 * putting it behind the same door as `solve()` would make purity a thing you
 * have to check rather than a thing the boundary gives you.
 *
 * ── What it does and does not buy ────────────────────────────
 *
 * Measured before it was written, because `solveKey` had been waiting for a
 * consumer since Phase 2 and "the timeline will need a cache" is the kind of
 * claim that builds the wrong thing. A solve costs ~0.14 ms at 6 nodes, ~0.36 ms at
 * 13 and ~1.7 ms at 31.
 *
 * It buys the EDIT path. Change the design and every point behind you has an
 * unchanged design, workload and traffic factor, so an eight-point timeline is
 * eight hits and one real solve.
 *
 * It does NOT buy the traffic slider. `trafficFactor` is part of the key — it
 * has to be, or the cache returns yesterday's answer at twice the load — so
 * every frame of a drag is a new key and a guaranteed miss. At 31 nodes an
 * eight-point timeline re-solving per frame is ~800 ms of work per second of
 * drag, and no cache fixes that. What the timeline does about it — it defers to
 * `useDeferredValue`, so the board stays live and this settles when the main
 * thread is idle — is its decision, not this file's.
 */

/**
 * Enough for a timeline plus the live answer, and bounded because a session is
 * long. Entries are not small: `NodeState.trace` carries an equation and its
 * terms per node, so a 30-node result is kilobytes rather than bytes.
 */
const DEFAULT_CAPACITY = 64;

export interface SolveCache {
  /** The cached answer, or a fresh one, which is the same answer. */
  solve: (input: SolveInput) => SolveResult;
  /** For tests and for deciding whether the capacity is wrong. */
  stats: () => { hits: number; misses: number; size: number };
}

export interface SolveCacheOptions {
  capacity?: number;
}

export function createSolveCache(
  components: ReadonlyMap<string, ComponentDefinition>,
  options: SolveCacheOptions = {},
): SolveCache {
  const capacity = options.capacity ?? DEFAULT_CAPACITY;

  // The mutable part, gathered rather than spread across three
  // free-floating `let`s.
  const state = {
    entries: new Map<string, SolveResult>(),
    hits: 0,
    misses: 0,
  };

  return {
    solve: (input) => {
      // An empty registry snapshot: the bundled registry is identified by
      // `input.registryVersion`, and a snapshot is what a SHARE LINK pins.
      // Nothing on this path serves one, and folding the whole registry into
      // every key to say so would cost more than it tells us.
      const key = solveKey(input, {}, components);
      const cached = state.entries.get(key);

      if (cached) {
        state.hits += 1;
        // Re-insert so the most recently used is last, which makes the eviction
        // below least-recently-used rather than first-computed. A rail returned
        // to repeatedly would otherwise age out on age alone.
        state.entries.delete(key);
        state.entries.set(key, cached);
        return cached;
      }

      state.misses += 1;
      const result = solve(input, { components });
      state.entries.set(key, result);

      // `Map` iterates in insertion order, so the first key is the oldest.
      if (state.entries.size > capacity) {
        const [oldest] = state.entries.keys();
        if (oldest !== undefined) state.entries.delete(oldest);
      }

      return result;
    },

    stats: () => ({ hits: state.hits, misses: state.misses, size: state.entries.size }),
  };
}
