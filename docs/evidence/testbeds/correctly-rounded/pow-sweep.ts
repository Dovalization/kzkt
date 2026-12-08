/**
 * The correctly rounded `pow` on 300,000 seeded inputs in five bands: against the test for exact
 * and midpoint powers where that test answers, and against the exact path elsewhere, as `pow`
 * itself chooses between them. Then the cost of one call against `**`.
 * `docs/evidence/scope-correctly-rounded.md` §5.
 *
 *   pnpm exec tsx docs/evidence/testbeds/correctly-rounded/pow-sweep.ts
 */
import {
  exactPathForTests,
  exactPowerForTests,
  pow,
} from "kzkt/simulation/solver/correctly-rounded";

const random = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const next = random(7);
const bands: [string, () => [number, number]][] = [
  ["x in (0, 10), y in (-20, 20)", () => [10 * next(), 40 * next() - 20]],
  ["x near 1, |y| up to 1e9", () => [1 + (next() - 0.5) * 1e-6, (next() - 0.5) * 2e9]],
  [
    "result near overflow",
    () => {
      const x = 1.01 + 9 * next();
      return [x, (700 + 9 * next()) / Math.log(x)];
    },
  ],
  [
    "result near underflow",
    () => {
      const x = 0.01 + 0.98 * next();
      return [x, -(690 + 17 * next()) / Math.log(x)];
    },
  ],
  [
    "the solver's shapes: q^(1/n), p^k",
    () =>
      next() < 0.5
        ? [next(), 1 / (1 + Math.floor(64 * next()))]
        : [next(), 1 + Math.floor(8 * next())],
  ],
];
for (const [name, draw] of bands) {
  const inputs = Array.from({ length: 60000 }, draw);
  const reference = ([x, y]: [number, number]) =>
    exactPowerForTests(x, y) ?? exactPathForTests.pow(x, y);
  const special = inputs.filter(([x, y]) => exactPowerForTests(x, y) !== undefined).length;
  const differ = inputs.filter((input) => !Object.is(pow(...input), reference(input))).length;
  console.log(
    `${name.padEnd(36)} differ ${differ} of ${inputs.length}, exact or midpoint ${special}`,
  );
}
const timing = Array.from(
  { length: 4096 },
  () => [next(), 1 / (1 + Math.floor(64 * next()))] as [number, number],
);
const time = (f: (x: number, y: number) => number) => {
  let sink = 0;
  for (let r = 0; r < 50; r++) for (const [x, y] of timing) sink += f(x, y);
  const start = process.hrtime.bigint();
  for (let r = 0; r < 300; r++) for (const [x, y] of timing) sink += f(x, y);
  return [Number(process.hrtime.bigint() - start) / (300 * timing.length), sink] as const;
};
console.log(
  `** ${time((x, y) => x ** y)[0].toFixed(1)} ns/call, pow ${time(pow)[0].toFixed(1)} ns/call`,
);
