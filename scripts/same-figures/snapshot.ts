/**
 * Every figure the solver gives, to the last bit, so that a change can prove it moves none. It
 * solves each scenario of the corpus and each bench tree, at six traffic factors, from a calm and
 * from a storm start, and reads each ladder. Each number is written as its 64 bits.
 *
 *   pnpm exec tsx scripts/same-figures/snapshot.ts write before.json
 *   pnpm exec tsx scripts/same-figures/snapshot.ts write after.json
 *   pnpm exec tsx scripts/same-figures/snapshot.ts compare before.json after.json
 *
 * `compare` names each path that differs and exits non-zero when one does.
 */
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { COMPONENT_REGISTRY, SCENARIOS } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { readLadder } from "kzkt/simulation/traffic-sweep";
import { readFileSync, writeFileSync } from "node:fs";

import { benchWorkload, fullPoolTree, retriedTree, tree } from "../../tests/bench/designs";

import type { LadderInput } from "kzkt/simulation/traffic-sweep";

const TRAFFIC_FACTORS = [0.5, 1, 2, 4, 8, 16];
const BENCH_SIZES = [13, 40, 251];
const STARTS = ["calm", "storm"] as const;

const bits = new DataView(new ArrayBuffer(8));

const encode = (value: unknown): unknown => {
  if (typeof value === "number") {
    bits.setFloat64(0, value);
    return `f64:${bits.getBigUint64(0).toString(16)}`;
  }
  if (value instanceof Map)
    return { map: [...value].map(([key, each]) => [encode(key), encode(each)]) };
  if (value instanceof Set) return { set: [...value].map(encode) };
  if (Array.isArray(value)) return value.map(encode);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, encode(each)]));
  }
  return value;
};

const ladderInputs = (): [string, LadderInput][] => [
  ...[...SCENARIOS.values()].map((scenario): [string, LadderInput] => [
    scenario.id,
    {
      design: buildScenarioStarterDesign(scenario),
      workload: scenario.workload,
      registryVersion: "snapshot",
    },
  ]),
  ...[tree, retriedTree, fullPoolTree].flatMap((shape) =>
    BENCH_SIZES.map((size): [string, LadderInput] => [
      `${shape.name} ${size.toString()}`,
      { design: shape(size), workload: benchWorkload, registryVersion: "snapshot" },
    ]),
  ),
];

const snapshot = (): Record<string, unknown> =>
  Object.fromEntries(
    ladderInputs().flatMap(([name, input]) => [
      ...TRAFFIC_FACTORS.flatMap((trafficFactor) =>
        STARTS.map((from) => [
          `${name} at ${trafficFactor.toString()}x from ${from}`,
          encode(solve({ ...input, trafficFactor }, { components: COMPONENT_REGISTRY, from })),
        ]),
      ),
      [`${name} ladder`, encode(readLadder(input, COMPONENT_REGISTRY))],
    ]),
  );

const differences = (before: unknown, after: unknown, path: string): string[] => {
  if (
    typeof before !== "object" ||
    before === null ||
    typeof after !== "object" ||
    after === null
  ) {
    return Object.is(before, after) ? [] : [path];
  }
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].flatMap((key) =>
    differences(
      (before as Record<string, unknown>)[key],
      (after as Record<string, unknown>)[key],
      `${path}.${key}`,
    ),
  );
};

const [command, first, second] = process.argv.slice(2);

if (command === "write" && first !== undefined) {
  const outputs = snapshot();
  writeFileSync(first, JSON.stringify(outputs));
  console.log(`${Object.keys(outputs).length.toString()} outputs written to ${first}`);
} else if (command === "compare" && first !== undefined && second !== undefined) {
  const before: unknown = JSON.parse(readFileSync(first, "utf8"));
  const after: unknown = JSON.parse(readFileSync(second, "utf8"));
  const differing = differences(before, after, "");
  console.log(`${differing.length.toString()} values differ`);
  differing.slice(0, 40).forEach((path) => {
    console.log(`  ${path}`);
  });
  process.exitCode = differing.length === 0 ? 0 : 1;
} else {
  console.error("usage: snapshot.ts write <file> | compare <before> <after>");
  process.exitCode = 2;
}
