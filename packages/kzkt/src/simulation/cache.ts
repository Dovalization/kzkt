import { solve, solveKey } from "kzkt/simulation/solver";

import type { ComponentDefinition } from "kzkt/registry/component";
import type { SolveInput, SolveResult } from "kzkt/simulation/output";

/**
 * Answers already computed, kept so reading a design's history does not
 * re-derive a past it has already derived.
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
 * claim that builds the wrong thing. Measured again on 2026-09-03, because the
 * timeline it was written for was deleted at Phase 38.5 and the paragraph here
 * still described it. `docs/scoping/scope-solve-cache.md` has the tables.
 *
 * The consumer is `commit-log.tsx`, and selecting a commit solves TWO designs:
 * that commit and its parent. So the sequence it exists for — reading down a
 * log — is one hit and one miss per click at ANY capacity, one included,
 * because a commit's parent is the next commit's own design. That 49% is
 * structural rather than stored.
 *
 * What the capacity buys is going back UP a log, and returning to a commit
 * already seen: 26% at a single entry against 75% unbounded over a walk down
 * and back. It stops separating from unbounded below about 32 commits — and a
 * cache lives only while the History tab is the mounted one, since the panel
 * renders the active tab alone.
 *
 * It does NOT buy the traffic slider. `trafficFactor` is part of the key — it
 * has to be, or the cache returns yesterday's answer at twice the load — so
 * every step of a drag is a new key and a guaranteed miss. The half that was
 * never priced is that those misses are RETAINED and evict what was worth
 * keeping: after a drag with a commit expanded, a walk down the log performs as
 * though the capacity were two.
 */

/**
 * Bounded because a session is long — and the bound is on COUNT while an
 * entry's cost is a function of the design, since `NodeState.trace` carries an
 * equation and its terms per node. About 20KB an entry at eight nodes and
 * 600KB at 251, so a full cache is 1MB on a corpus design and 39MB on an
 * imported one.
 *
 * Nothing reached by clicking gets near it. What can is a traffic drag, whose
 * entries are all dead ones.
 */
const DEFAULT_CAPACITY = 64;

export interface SolveCache {
  /** The cached answer, or a fresh one, which is the same answer. */
  solve: (input: SolveInput) => SolveResult;
  /** For tests, and for the measurement that decided the capacity above. */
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
