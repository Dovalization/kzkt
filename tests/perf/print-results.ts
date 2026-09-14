import { existsSync, readFileSync } from "node:fs";

import { ENVIRONMENT_FILE, median, RESULTS_FILE } from "./measure";

import type { Measurement } from "./measure";

/**
 * The targets come from outside the project, as the audit note says: 100 ms for a response that
 * feels immediate and 16.7 ms for a frame at 60 frames each second, both from the RAIL model, and
 * 2.5 s for a good Largest Contentful Paint.
 */
const TARGETS: Readonly<Record<string, string>> = {
  "Open time": "2,500 ms",
  "Frame time, traffic animation (median frame)": "16.7 ms",
  "Frame time, traffic animation (worst frame)": "16.7 ms",
  "Frame time, pan and zoom (median frame)": "16.7 ms",
  "Frame time, pan and zoom (worst frame)": "16.7 ms",
  "Edit to answer": "100 ms",
  "Answer lag, traffic drag (median)": "100 ms",
  "Answer lag, traffic drag (worst)": "100 ms",
};

const format = (value: number): string => value.toFixed(value < 10 ? 2 : 1);

/** Prints one table of every measurement of the run: its median and its worst value. */
export default function printResults(): void {
  if (!existsSync(RESULTS_FILE)) return;

  const measurements = readFileSync(RESULTS_FILE, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as Measurement);

  const rows = measurements.map(
    ({ measure, design, unit, values }) =>
      `| ${measure} | ${design} | ${format(median(values))} ${unit} | ${format(Math.max(...values))} ${unit} | ${TARGETS[measure] ?? "—"} |`,
  );

  const environment = existsSync(ENVIRONMENT_FILE)
    ? readFileSync(ENVIRONMENT_FILE, "utf8")
    : "No environment was recorded.";

  console.log(
    [
      "",
      environment,
      "",
      "| Measure | Design | Median | Worst | Target |",
      "| ------- | ------ | ------ | ----- | ------ |",
      ...rows,
    ].join("\n"),
  );
}
