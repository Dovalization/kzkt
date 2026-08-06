import { canonicalDesignForm } from "@/design/content-hash";

import type { RegistrySnapshot } from "@/design/share-link";
import type { SolveInput } from "@/simulation/output";

/**
 * The solve cache key: design ⊕ workload ⊕ registry ⊕ traffic.
 *
 * A different question from `contentHash`, which is why it is a different
 * hash. `contentHash` answers *which design is this* and must not move when
 * the traffic slider does — a design saved before anyone set a workload still
 * has an identity. This answers *have I computed this already*, and has to
 * include everything `solve` reads or the cache returns yesterday's answer.
 *
 * `solve` is pure, which is the only reason a cache key is sound at all.
 */
export function solveKey(input: SolveInput, registrySnapshot: RegistrySnapshot): string {
  return JSON.stringify({
    design: canonicalDesignForm(input.design),
    workload: input.workload,
    registryVersion: input.registryVersion,
    // Included, unlike in `contentHash`: the same topology under twice the
    // traffic is a different answer.
    trafficFactor: input.trafficFactor ?? 1,
    registrySnapshot,
  });
}
