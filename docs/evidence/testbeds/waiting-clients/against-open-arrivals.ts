// Clients that wait for an answer against the open arrivals that the board assumes, on the rows
// of the error table that are in overload. Phase 56.5, step 4. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/waiting-clients/against-open-arrivals.ts
//
// A closed loop of N clients with an exponential think time Z offers N / (Z + R), where R is the
// time to an answer or a failure. N is rps × (Z + R0) / 1000, where R0 is the median time to an
// answer at a twentieth of the rate, so a calm closed loop offers the rate of the row. Each Z is a
// different population of clients: 1 s is people, 100 ms is a busy caller.
import { solveOnBoard } from "../../../../tests/event-simulation/board";
import { REGIMES } from "../../../../tests/event-simulation/regimes";
import { EVENT_SIMULATION_SEED, simulate } from "../../../../tests/event-simulation/simulate";

import type { Measured } from "../../../../tests/event-simulation/simulate";

const ROWS = [
  "held-slots",
  "held-slots-parallel",
  "back-pressure",
  "over-rate",
  "stall",
  "stall-with-budget",
];
const THINK_MS = [1000, 100];

const entryOf = (measured: ReadonlyMap<string, Measured>, entryId: string): Measured => {
  const entry = measured.get(entryId);
  if (!entry) throw new Error(`no entry ${entryId}`);
  return entry;
};

const describe = (label: string, figures: Measured): string =>
  `${label.padEnd(22)} offered ${figures.offeredRps.toFixed(0).padStart(5)}  answered ${figures.answeredRps.toFixed(0).padStart(5)}  errors ${(figures.errorRate * 100).toFixed(1).padStart(5)}%  p50 ${figures.p50Ms.toFixed(0).padStart(5)} ms  p99 ${figures.p99Ms.toFixed(0).padStart(5)} ms`;

for (const name of ROWS) {
  const regime = REGIMES.find((each) => each.name === name);
  if (!regime) throw new Error(`no row ${name}`);
  const entryId = regime.services[0]?.id ?? "";
  console.log(`\n${name} — ${regime.about} (${String(regime.rps)} rps)`);

  const board = solveOnBoard(regime, "fanout")[entryId];
  if (board) {
    console.log(
      `${"board".padEnd(22)} offered ${board.offeredRps.toFixed(0).padStart(5)}  answered ${(board.offeredRps * (1 - board.errorRate)).toFixed(0).padStart(5)}  errors ${(board.errorRate * 100).toFixed(1).padStart(5)}%`,
    );
  }
  console.log(describe("open arrivals", entryOf(simulate(regime, EVENT_SIMULATION_SEED), entryId)));
  const calm = { ...regime, rps: regime.rps / 20 };
  const { stall: _stall, ...calmWithoutStall } = calm;
  const calmMs = entryOf(simulate(calmWithoutStall, EVENT_SIMULATION_SEED), entryId).p50Ms;
  for (const thinkMs of THINK_MS) {
    const population = Math.round((regime.rps * (thinkMs + calmMs)) / 1000);
    const closed = simulate(regime, EVENT_SIMULATION_SEED, { population, thinkMs });
    console.log(
      describe(`${String(population)} clients, Z ${String(thinkMs)} ms`, entryOf(closed, entryId)),
    );
  }
}
