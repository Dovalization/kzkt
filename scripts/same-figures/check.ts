/**
 * The same figures in each engine: the solver in Node against the solver in Chromium, WebKit and
 * Firefox, on each design of the corpus and of the bench. Phase 56.5, step 5. On demand, and out of
 * `pnpm test` and CI, because it needs the three browser engines on disk.
 *
 *   pnpm check:engines
 *
 * Each number must be the same to the last bit. The script names each path that differs, and it
 * exits non-zero when one does.
 */
import { build } from "esbuild";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { SCENARIOS } from "kzkt/registry/loader";
import { chromium, firefox, webkit } from "playwright";

import { benchWorkload, fullPoolTree, retriedTree, tree } from "../../tests/bench/designs";

import type { SolveInput } from "kzkt/simulation/output";

const ENTRY = new URL("./entry.ts", import.meta.url).pathname;
const TRAFFIC_FACTORS = [0.5, 1, 2, 4, 8];
const BENCH_SIZES = [13, 40, 251];

const corpusInputs: SolveInput[] = [...SCENARIOS.values()].flatMap((scenario) =>
  TRAFFIC_FACTORS.map((trafficFactor) => ({
    design: buildScenarioStarterDesign(scenario),
    workload: scenario.workload,
    registryVersion: "same-figures",
    trafficFactor,
  })),
);

const benchInputs: SolveInput[] = [tree, retriedTree, fullPoolTree].flatMap((shape) =>
  BENCH_SIZES.flatMap((size) =>
    TRAFFIC_FACTORS.map((trafficFactor) => ({
      design: shape(size),
      workload: benchWorkload,
      registryVersion: "same-figures",
      trafficFactor,
    })),
  ),
);

const inputs = [...corpusInputs, ...benchInputs];

/** Each leaf that differs, by its path. A number differs when its bits differ. */
const differences = (expected: unknown, actual: unknown, path: string): string[] => {
  if (typeof expected === "number" && typeof actual === "number") {
    return Object.is(expected, actual) ? [] : [`${path}: ${String(expected)} → ${String(actual)}`];
  }
  if (Array.isArray(expected) && Array.isArray(actual)) {
    const lengths = expected.length === actual.length ? [] : [`${path}: length`];
    return [
      ...lengths,
      ...expected.flatMap((item, index) =>
        differences(item, actual[index], `${path}[${String(index)}]`),
      ),
    ];
  }
  if (
    typeof expected === "object" &&
    expected !== null &&
    typeof actual === "object" &&
    actual !== null
  ) {
    const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
    return [...keys].flatMap((key) =>
      differences(
        (expected as Record<string, unknown>)[key],
        (actual as Record<string, unknown>)[key],
        `${path}.${key}`,
      ),
    );
  }
  return Object.is(expected, actual) ? [] : [`${path}: ${String(expected)} → ${String(actual)}`];
};

const bundle = await build({
  entryPoints: [ENTRY],
  bundle: true,
  format: "iife",
  platform: "browser",
  write: false,
  logLevel: "silent",
});
const script = bundle.outputFiles[0]?.text ?? "";

// The same bundle in Node, so the comparison is of engines and not of two builds.
new Function(script)();
const answerAll = (globalThis as unknown as { answerAll: (all: SolveInput[]) => unknown[] })
  .answerAll;
// Through JSON, as the answers from a page arrive, so a non-finite number reads the same both ways.
const expected = JSON.parse(JSON.stringify(answerAll(inputs))) as unknown[];

const engines = { chromium, webkit, firefox };
const failures = await Object.entries(engines).reduce<Promise<number>>(
  async (counted, [name, engine]) => {
    const total = await counted;
    const browser = await engine.launch();
    const page = await browser.newPage();
    await page.setContent("<!DOCTYPE html><html><body></body></html>");
    await page.addScriptTag({ content: script });
    const actual = (await page.evaluate(
      (all) =>
        (globalThis as unknown as { answerAll: (each: unknown[]) => unknown[] }).answerAll(all),
      inputs as unknown[],
    )) as unknown[];
    await browser.close();

    const found = differences(expected, JSON.parse(JSON.stringify(actual)), "");
    const numberPattern = /: (-?[\d.e+-]+) → (-?[\d.e+-]+)$/;
    const relativeErrors = found.flatMap((line) => {
      const match = numberPattern.exec(line);
      if (!match) return [];
      const [before, after] = [Number(match[1]), Number(match[2])];
      return [Math.abs(after - before) / Math.max(Math.abs(before), Number.MIN_VALUE)];
    });
    const largest = relativeErrors.reduce((most, each) => Math.max(most, each), 0);
    const notNumbers = found.filter((line) => !numberPattern.test(line));
    console.log(
      `${name.padEnd(9)} ${String(inputs.length)} inputs: ${String(found.length)} values differ, ${String(notNumbers.length)} of them not numbers. Largest relative difference ${largest.toExponential(1)}`,
    );
    notNumbers.slice(0, 10).forEach((line) => console.log(`  ${line}`));
    return total + found.length;
  },
  Promise.resolve(0),
);

process.exit(failures === 0 ? 0 : 1);
