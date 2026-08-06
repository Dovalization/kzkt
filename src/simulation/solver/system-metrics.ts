import { ratesAt, totalFrom } from "./class-rates";
import { interpolateP95 } from "./quantiles";

import type { ClassRates } from "./class-rates";
import type { NodeState, SolveResult } from "@/simulation/output";

/**
 * The headline: one throughput, one latency curve, one availability.
 *
 * Split out of `solve.ts` when that file passed its line budget, and the seam is a
 * real one rather than a size convenience — everything else in there shapes ONE node
 * from what the fixed point left it, while this collapses the whole graph to the four
 * numbers the header shows. It reads `NodeState` and the entry rates, and nothing
 * reads it back.
 */

export const systemMetrics = (
  nodes: Record<string, NodeState>,
  entries: Map<string, Map<string, number>>,
  entryLatencyP50: (nodeId: string) => number,
  failureByNodeClass: ReadonlyMap<string, ClassRates>,
): SolveResult["system"] => {
  const totalRps = [...entries.values()].reduce((sum, rates) => sum + totalFrom(rates), 0);

  // The longest synchronous path from any entry point, which is what a caller
  // actually waits for. Latencies already include downstream, so the entry
  // nodes carry the whole path. Each quantile takes its own maximum: the
  // slowest path at the median need not be the slowest at the tail.
  //
  // A maximum over CLASSES as well, because `NodeState.latencyMs` is already
  // the worst class's. Stated rather than left to be discovered: with a second
  // class this headline is the slowest class's tail regardless of how little
  // traffic it carries, so a nightly batch at half a percent of the load owns
  // the number the header shows.
  //
  // Left as the maximum on purpose. The walk gates a child out of a quantile
  // when its reach falls under 1−q, and the same gate applied here would be
  // consistent — but it needs a rule for the case where no class clears the
  // bar, it puts a second step-change into a headline number, and overstating
  // a tail is the safe direction for a tool whose whole claim is that it does
  // not overclaim. A real decision, not an oversight.
  const entryIds = [...entries.keys()];
  const p99 = Math.max(0, ...entryIds.map((nodeId) => nodes[nodeId]?.latencyMs ?? 0));
  const p50 = Math.max(0, ...entryIds.map(entryLatencyP50));

  // The chance a request that ENTERED the system ultimately failed — the
  // walked failure rate at each entry point, weighted by how much traffic
  // enters there. The same quantity the node panel calls `errorRate`, at the
  // same boundary a user means by "availability".
  //
  // It replaced `(Σoffered − Σserved) / Σoffered` summed over every node,
  // which was a different quantity wearing the same name: hop-weighted
  // shedding. A request crossing three nodes counted three times, and
  // `baseErrorRate` and timeouts never reached it at all, so a chain whose
  // entry failure was visibly nonzero still headlined 100.0% available.
  const weightedEntryFailure = [...entries.entries()].reduce(
    (sum, [nodeId, rates]) =>
      sum +
      [...rates].reduce(
        (nodeSum, [classId, rps]) =>
          nodeSum + rps * (ratesAt(failureByNodeClass, nodeId).get(classId) ?? 0),
        0,
      ),
    0,
  );
  const errorRate = totalRps > 0 ? weightedEntryFailure / totalRps : 0;

  // A straight sum, unlike everything above it: cost is provisioned rather
  // than served, so it has no entry point to weight by and no path to walk —
  // every node counts once, whether or not any traffic reaches it.
  const costUnits = Object.values(nodes).reduce((sum, node) => sum + node.costUnits, 0);

  return {
    totalRps,
    // Walked from `serviceTimeMs.p50`, not scaled from p99. The old `p99 × 0.35`
    // had nothing behind the 0.35, and no single ratio could have been right:
    // the registry's declared pairs run 45/12, 18/3 and 4/1, so the components
    // do not even share a tail shape.
    p50,
    p95: interpolateP95(p50, p99),
    p99,
    errorRate,
    availability: 1 - errorRate,
    costUnits,
  };
};
