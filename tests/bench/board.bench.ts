import { buildComponentRegistry, buildRuleRegistry } from "kzkt/registry/loader";
import { findCriticalPathEdgeIds } from "kzkt/simulation/critical-path";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import {
  buildWorstFindingBySubject,
  collectFindings,
} from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";
import { toSourceNodeIds } from "kzkt/simulation/workload";
import { bench, describe } from "vitest";

import { buildEdgeBadgeKinds } from "@/board/edge-badges";

import { benchWorkload, tree } from "./designs";

/**
 * What `board.tsx` recomputes when the solution changes — which is every pointer
 * frame of a traffic drag, the same cadence the solver runs at.
 *
 * Here because the solve is NOT the whole per-frame cost and this project has
 * twice quoted a frame budget as if it were. `collectFindings` was the first
 * omission and turned out to be 4% of the solve; these four are the rest of the
 * path, and `findCriticalPathEdgeIds` is a graph traversal rather than a map, so it is
 * the one with room to surprise.
 *
 * Read `mean` and `p75`. See `solver.bench.ts` for why the tail columns are not
 * trustworthy in this harness.
 */
const components = buildComponentRegistry();
const rules = buildRuleRegistry();
const MIN_SAMPLES = { iterations: 200 } as const;

for (const size of [50, 250]) {
  const design = tree(size);
  const input = { design, workload: benchWorkload, registryVersion: "bench", trafficFactor: 1 };
  const solution = solve(input, { components });
  const findings = collectFindings(
    rules,
    buildRuleContext(design, solution, components, benchWorkload),
  );
  const edgeFindings = buildWorstFindingBySubject(findings, "edge");
  const sources = toSourceNodeIds(benchWorkload);

  describe(`${design.nodes.length.toString()} nodes`, () => {
    bench(
      "findCriticalPathEdgeIds",
      () => {
        findCriticalPathEdgeIds(design, solution.edges, sources);
      },
      MIN_SAMPLES,
    );

    bench(
      "worstFindingBySubject x2",
      () => {
        buildWorstFindingBySubject(findings, "edge");
        buildWorstFindingBySubject(findings, "node");
      },
      MIN_SAMPLES,
    );

    bench(
      "buildEdgeBadgeKinds over every edge",
      () => {
        design.edges.map((edge) => [edge.id, buildEdgeBadgeKinds(edge, edgeFindings.has(edge.id))]);
      },
      MIN_SAMPLES,
    );
  });
}
