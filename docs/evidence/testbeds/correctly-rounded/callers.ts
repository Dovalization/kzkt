/**
 * Who calls `Math.exp` and `Math.log` in one solve of the retried tree at 251 nodes, and how many
 * distinct arguments each caller passes. `docs/evidence/scope-correctly-rounded.md` §4.
 *
 *   pnpm exec tsx docs/evidence/testbeds/correctly-rounded/callers.ts 4   (the traffic factor, 1 if omitted)
 */
import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { benchWorkload, retriedTree } from "../../../../tests/bench/designs";
const mathExp = Math.exp,
  mathLog = Math.log;
const tally = new Map<string, number>();
const distinct = new Map<string, Set<number>>();
const record = (fn: string, x: number) => {
  const frames = (new Error().stack ?? "")
    .split("\n")
    .slice(3, 5)
    .map((line) =>
      line
        .trim()
        .replace(/^at /, "")
        .replace(/\(.*\/src\//, "(")
        .replace(/:\d+\)$/, ")"),
    );
  const key = `${fn} ← ${frames.join(" ← ")}`;
  tally.set(key, (tally.get(key) ?? 0) + 1);
  const seen = distinct.get(key) ?? new Set();
  seen.add(x);
  distinct.set(key, seen);
};
Math.exp = (x: number) => {
  record("exp", x);
  return mathExp(x);
};
Math.log = (x: number) => {
  record("log", x);
  return mathLog(x);
};
const factor = Number(process.argv[2] ?? 1);
solve(
  {
    design: retriedTree(251),
    workload: benchWorkload,
    registryVersion: "x",
    trafficFactor: factor,
  },
  { components: COMPONENT_REGISTRY },
);
const total = [...tally.values()].reduce((a, b) => a + b, 0);
const allDistinct = new Set([...distinct.values()].flatMap((s) => [...s])).size;
console.log(`factor ${factor}: ${total} calls, ${allDistinct} distinct arguments across all`);
[...tally]
  .sort((a, b) => b[1] - a[1])
  .slice(0, 10)
  .forEach(([key, n]) =>
    console.log(String(n).padStart(6), String(distinct.get(key)!.size).padStart(6), key),
  );
