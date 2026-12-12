import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, SCENARIOS } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { readLadder } from "kzkt/simulation/traffic-sweep";
import { bench, describe } from "vitest";

import { benchWorkload, fullPoolTree, retriedTree } from "./designs";

import type { LadderInput } from "kzkt/simulation/traffic-sweep";

/**
 * What headroom asks for: the whole ladder, nine rungs from calm and from a storm, and the search
 * between rungs. `docs/evidence/scope-solver-speed.md` item 0 — the baseline the other items in
 * that note are measured against. Reported, never asserted, for the reason `solver.bench.ts`
 * gives.
 *
 * One rung at 16× is timed beside each ladder, because the top rung is the one a design is most
 * likely to break on, and a solve past its break takes the most rounds.
 */
const MIN_SAMPLES = { iterations: 20 } as const;
const components = buildComponentRegistry();

const checkout = SCENARIOS.get("checkout.fan-out");
if (checkout === undefined) throw new Error("the corpus has no checkout.fan-out scenario");

const ladderInputs: [string, LadderInput][] = [
  [
    "checkout.fan-out",
    {
      design: buildScenarioStarterDesign(checkout),
      workload: checkout.workload,
      registryVersion: "bench",
    },
  ],
  ...[51, 251].map((size): [string, LadderInput] => [
    `${size.toString()} nodes, every edge retried`,
    { design: retriedTree(size), workload: benchWorkload, registryVersion: "bench" },
  ]),
  [
    "51 nodes, a full thread pool",
    { design: fullPoolTree(51), workload: benchWorkload, registryVersion: "bench" },
  ],
];

for (const [name, input] of ladderInputs) {
  describe(name, () => {
    bench(
      "readLadder",
      () => {
        readLadder(input, components);
      },
      MIN_SAMPLES,
    );

    bench(
      "one rung at 16×",
      () => {
        solve({ ...input, trafficFactor: 16 }, { components });
      },
      MIN_SAMPLES,
    );
  });
}
