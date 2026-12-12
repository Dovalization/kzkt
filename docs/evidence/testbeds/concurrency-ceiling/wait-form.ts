// How the p50 and the p99 read the wait for a thread below the limit of a pool, against the
// exponential event simulation. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/wait-form.ts [file]
//   KZKT_WAIT_FORM=ln2 pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/wait-form.ts [file]
//
// It needs `closed-network-prototype.patch`, `per-node-damping.patch` and `wait-form.patch`, in
// that order. The prototype gives the p50 what `ln2` gives it, and the p99 what `larger` gives it
// with the cap. `wait-form.patch` puts a switch on top of it. `KZKT_WAIT_FORM` is one of seven
// forms, and with no form the switch gives `mean`. Without the patch, this file measures the
// prototype, and its first line still says `mean`.
//
//   - `mean` adds the mean wait for a thread to the p50 and to the p99
//   - `ln2` adds ln 2 of that mean to the p50, which is the median of an exponential wait
//   - `median` adds the median of the wait to the p50. The wait is 0 for a request that finds a
//     free thread, and else exponential
//   - `mixture` reads the p50 and the p99 from the sum of that wait and the latency with no wait
//   - `tail`, `larger` and `spread` give the p50 what `ln2` gives it. Each reads the p99 from the
//     p99 of the wait. `tail` adds it to the p99. `larger` takes the larger of two sums: the p99 of
//     one part with the mean of the other. `spread` adds the two means, and the root of the sum of
//     the squares of what each p99 has above its mean
//
// With `KZKT_WAIT_CAP=1`, the p99 of the wait in those three forms is not longer than the wait of a
// full queue: its places, divided by the limit of the pool. Without it, the p99 of a node just
// below its limit is above the p99 of the full node, and a design with retries can lose its
// steady state.
//
// Each design is a row of the error table, at shares of a rate. For `held-threads` that rate is
// the rate of the servers, and the limit of the pool is 0.838 of it. For `pool-wait` it is
// threads ÷ hold. `narrow-pool-12` has no call, so no form changes it.
//
// The rise is a quantile less its value at a tenth of the rate, on the board and in the event
// simulation. It leaves out what the shape of the service time does to a quantile with no wait:
// the board reads the declared log-normal, and the event simulation draws exponential work.
//
// Each figure of the event simulation is the mean of five seeds of 900 seconds. With a file, those
// figures are read from it, and written to it where it does not exist.
//
// The last lines are the two rows of the error table with such a wait, as the form gives them:
// the declared service times, and the one seed of the table.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { solveOnBoard } from "../../../../tests/event-simulation/board";
import { measureErrorRows } from "../../../../tests/event-simulation/error-rows";
import { REGIMES } from "../../../../tests/event-simulation/regimes";
import { EVENT_SIMULATION_SEED, simulate } from "../../../../tests/event-simulation/simulate";

import type { Regime } from "../../../../tests/event-simulation/regimes";

interface Quantiles {
  p50Ms: number;
  p99Ms: number;
}

const SEEDS = [11, 23, 37, 41, 59];
const BASE_SHARE = 0.1;
const SERVER_RPS = 400 / 3;
const POOL_WAIT_RPS = 340;
/** The rows of the error table with a wait for a thread below the limit of a pool. */
const ROWS_WITH_A_WAIT = ["held-threads", "pool-wait"];
const FAMILIES: { name: string; fullRps: number; shares: number[] }[] = [
  { name: "held-threads", fullRps: SERVER_RPS, shares: [0.6, 0.7, 0.75, 0.8] },
  { name: "pool-wait", fullRps: POOL_WAIT_RPS, shares: [0.7, 0.8, 0.9, 0.95] },
  { name: "narrow-pool-12", fullRps: SERVER_RPS, shares: [0.7, 0.8, 0.9, 0.95] },
];

const [simulatedFile] = process.argv.slice(2);
const simulated: Record<string, Quantiles> =
  simulatedFile !== undefined && existsSync(simulatedFile)
    ? (JSON.parse(readFileSync(simulatedFile, "utf8")) as Record<string, Quantiles>)
    : {};

const meanOf = (values: number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

const regimeNamed = (name: string): Regime => {
  const regime = REGIMES.find((candidate) => candidate.name === name);
  if (!regime) throw new Error(`the error table has no ${name}`);
  return regime;
};

const regimeAt = (name: string, fullRps: number, share: number): Regime => {
  const regime = regimeNamed(name);
  return {
    ...regime,
    name: `${name} at ${share.toFixed(2)}`,
    rps: fullRps * share,
    serviceTimes: "exponential",
  };
};

const simulatedAt = (regime: Regime): Quantiles => {
  const known = simulated[regime.name];
  if (known) return known;
  const runs = SEEDS.map((seed) => {
    const measured = simulate(regime, seed).get("a");
    if (!measured) throw new Error(`${regime.name}: no figures for a`);
    return measured;
  });
  const quantiles = {
    p50Ms: meanOf(runs.map((run) => run.p50Ms)),
    p99Ms: meanOf(runs.map((run) => run.p99Ms)),
  };
  simulated[regime.name] = quantiles;
  return quantiles;
};

const boardAt = (regime: Regime): Quantiles => {
  const state = solveOnBoard(regime, "fanout").a;
  if (!state) throw new Error(`${regime.name}: no answer for a`);
  return { p50Ms: state.latencyP50Ms, p99Ms: state.latencyP99Ms };
};

const signedPercent = (boardValue: number, simulatedValue: number): string => {
  const difference = (boardValue / simulatedValue - 1) * 100;
  return `${difference >= 0 ? "+" : "−"}${Math.abs(difference).toFixed(0)}%`.padStart(6);
};
const padded = (value: number): string => value.toFixed(1).padStart(7);

console.log(`Form of the wait: ${process.env.KZKT_WAIT_FORM ?? "mean"}\n`);
console.log(
  "  design                    |     p50: event   board  error |    rise of the p50   board  error |    rise of the p99   board  error",
);

FAMILIES.forEach(({ name, fullRps, shares }) => {
  const baseRegime = regimeAt(name, fullRps, BASE_SHARE);
  const baseSimulated = simulatedAt(baseRegime);
  const baseBoard = boardAt(baseRegime);

  shares.forEach((share) => {
    const regime = regimeAt(name, fullRps, share);
    const event = simulatedAt(regime);
    const board = boardAt(regime);
    const eventRise = {
      p50Ms: event.p50Ms - baseSimulated.p50Ms,
      p99Ms: event.p99Ms - baseSimulated.p99Ms,
    };
    const boardRise = {
      p50Ms: board.p50Ms - baseBoard.p50Ms,
      p99Ms: board.p99Ms - baseBoard.p99Ms,
    };
    console.log(
      `  ${regime.name.padEnd(25)} | ${padded(event.p50Ms).padStart(14)} ${padded(board.p50Ms)} ${signedPercent(board.p50Ms, event.p50Ms)} | ${padded(eventRise.p50Ms).padStart(18)} ${padded(boardRise.p50Ms)} ${signedPercent(boardRise.p50Ms, eventRise.p50Ms)} | ${padded(eventRise.p99Ms).padStart(18)} ${padded(boardRise.p99Ms)} ${signedPercent(boardRise.p99Ms, eventRise.p99Ms)}`,
    );
  });
});

const signedFigure = (figure: number | undefined, unit: string): string => {
  if (figure === undefined) return "—".padStart(8);
  const size = Math.abs(figure).toFixed(unit === "" ? 2 : 0);
  const sign = figure > 0 ? "+" : "−";
  return `${Number(size) === 0 ? "" : sign}${size}${unit}`.padStart(8);
};

console.log("\n  row of the error table    | answered   errors      p50      p99");
ROWS_WITH_A_WAIT.forEach((name) => {
  measureErrorRows(regimeNamed(name), EVENT_SIMULATION_SEED).forEach((row) => {
    console.log(
      `  ${row.design.padEnd(25)} | ${signedFigure(row.answeredPercent, "%")} ${signedFigure(row.errorPoints, "")} ${signedFigure(row.p50Percent, "%")} ${signedFigure(row.p99Percent, "%")}`,
    );
  });
});

if (simulatedFile !== undefined) writeFileSync(simulatedFile, JSON.stringify(simulated, null, 1));
