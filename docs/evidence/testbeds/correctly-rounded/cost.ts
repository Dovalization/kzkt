/**
 * The cost of the correctly rounded `exp` and `log`: each against the built-in function, the exact
 * path alone, the calls in one solve of two bench trees, and the time of that solve.
 * `docs/evidence/scope-correctly-rounded.md` §3.
 *
 *   FACTOR=4 pnpm exec tsx docs/evidence/testbeds/correctly-rounded/cost.ts   (FACTOR defaults to 1)
 */
import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { exactPathForTests, exp, log } from "kzkt/simulation/solver/correctly-rounded";
import { benchWorkload, retriedTree, fullPoolTree } from "../../../../tests/bench/designs";

const inputsE = Array.from(
  { length: 4096 },
  (_, i) => -8 + (16 * ((i * 2654435761) % 4096)) / 4096 + 1e-7 * i,
);
const inputsL = Array.from(
  { length: 4096 },
  (_, i) => 0.01 + (100 * ((i * 2654435761) % 4096)) / 4096 + 1e-7 * i,
);
const time = (name: string, f: (x: number) => number, xs: number[], rounds = 400) => {
  let sink = 0;
  for (let r = 0; r < 50; r++) for (const x of xs) sink += f(x);
  const start = process.hrtime.bigint();
  for (let r = 0; r < rounds; r++) for (const x of xs) sink += f(x);
  const ns = Number(process.hrtime.bigint() - start) / (rounds * xs.length);
  console.log(`${name.padEnd(14)} ${ns.toFixed(1)} ns/call`, sink === 42 ? "" : "");
  return ns;
};
const mathExp = Math.exp,
  mathLog = Math.log;
const tMathE = time("Math.exp", (x) => mathExp(x), inputsE);
const tE = time("exp", exp, inputsE);
const tMathL = time("Math.log", (x) => mathLog(x), inputsL);
const tL = time("log", log, inputsL);
time("exact exp", exactPathForTests.exp, inputsE.slice(0, 200), 3);
time("exact log", exactPathForTests.log, inputsL.slice(0, 200), 3);

// Calls per solve: count Math.exp and Math.log while solving.
const counts = { exp: 0, log: 0 };
Math.exp = (x: number) => {
  counts.exp++;
  return mathExp(x);
};
Math.log = (x: number) => {
  counts.log++;
  return mathLog(x);
};
for (const [name, design] of [
  ["retried 251 @factor", retriedTree(251)],
  ["fullPool 251 @factor", fullPoolTree(251)],
] as const) {
  counts.exp = counts.log = 0;
  solve(
    {
      design,
      workload: benchWorkload,
      registryVersion: "x",
      trafficFactor: Number(process.env.FACTOR ?? 1),
    },
    { components: COMPONENT_REGISTRY },
  );
  const extra = (counts.exp * (tE - tMathE) + counts.log * (tL - tMathL)) / 1e6;
  console.log(
    `${name}: ${counts.exp} exp, ${counts.log} log per solve -> about ${extra.toFixed(2)} ms more`,
  );
}
Math.exp = mathExp;
Math.log = mathLog;
for (const [name, design] of [
  ["retried 251 @factor", retriedTree(251)],
  ["fullPool 251 @factor", fullPoolTree(251)],
] as const) {
  const run = () =>
    solve(
      {
        design,
        workload: benchWorkload,
        registryVersion: "x",
        trafficFactor: Number(process.env.FACTOR ?? 1),
      },
      { components: COMPONENT_REGISTRY },
    );
  for (let i = 0; i < 5; i++) run();
  const start = process.hrtime.bigint();
  for (let i = 0; i < 20; i++) run();
  console.log(
    `${name}: ${(Number(process.hrtime.bigint() - start) / 20 / 1e6).toFixed(1)} ms per solve`,
  );
}
