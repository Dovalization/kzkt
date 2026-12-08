import { chromium, firefox, webkit } from "playwright";

const NAMES = [
  "exp",
  "log",
  "pow",
  "sqrt",
  "expm1",
  "log1p",
  "cbrt",
  "log2",
  "log10",
  "sin",
  "atan",
  "hypot",
] as const;
const samples = Array.from({ length: 4000 }, (_, index) => {
  const x = Math.sin(index * 12.9898) * 43758.5453;
  return (x - Math.floor(x)) * 20 - 5;
});

const run = (names: readonly string[], values: number[]) =>
  names.map((name) =>
    values.map((value) => {
      const fn = (Math as unknown as Record<string, (a: number, b?: number) => number>)[name];
      if (!fn) return Number.NaN;
      return name === "pow"
        ? fn(Math.abs(value) + 0.1, value / 3)
        : name === "hypot"
          ? fn(value, value / 2)
          : fn(
              name === "log" || name.startsWith("log") || name === "sqrt"
                ? Math.abs(value) + 1e-3
                : value,
            );
    }),
  );

const expected = run(NAMES, samples);
for (const [label, engine] of Object.entries({ chromium, webkit, firefox })) {
  const browser = await engine.launch();
  const page = await browser.newPage();
  const actual = (await page.evaluate(
    ({ names, values, source }) =>
      new Function("names", "values", `return (${source})(names, values)`)(names, values),
    { names: [...NAMES], values: samples, source: run.toString() },
  )) as number[][];
  await browser.close();
  const report = NAMES.map((name, index) => {
    const differ = (expected[index] ?? []).filter(
      (value, at) => !Object.is(value, actual[index]?.[at]),
    ).length;
    return `${name} ${String(differ)}`;
  });
  console.log(label.padEnd(9), report.join("  "));
}
