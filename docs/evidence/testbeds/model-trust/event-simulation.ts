// The event simulation's report: each design, simulated and solved, side by side. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/model-trust/event-simulation.ts          each regime
//   pnpm exec tsx docs/evidence/testbeds/model-trust/event-simulation.ts stall    a regime by name
//   pnpm exec tsx docs/evidence/testbeds/model-trust/event-simulation.ts chain 7  another seed
//
// `scope-model-trust.md` holds the results. The simulation and the designs moved into
// `tests/event-simulation/` at Phase 57.5, where the test suite holds their error in `MODEL.md` §9.
// This file prints the detail that the table leaves out: each service's offered rate, both ways of
// stating a rare call, and the timeline of a stall.
import { solveOnBoard } from "../../../../tests/event-simulation/board";
import { hasRareCall, REGIMES } from "../../../../tests/event-simulation/regimes";
import { EVENT_SIMULATION_SEED, simulate } from "../../../../tests/event-simulation/simulate";

import type { NodeState } from "kzkt/simulation/output";

const figure = (value: number): string =>
  value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2);
const percent = (value: number): string => `${(value * 100).toFixed(value < 0.1 ? 2 : 1)}%`;
const difference = (boardValue: number, eventSimulationValue: number): string => {
  if (eventSimulationValue === 0) return boardValue === 0 ? "0%" : "n/a";
  const rounded = Math.round((boardValue / eventSimulationValue - 1) * 100);
  return `${rounded > 0 ? "+" : ""}${String(rounded)}%`;
};

const only = process.argv[2];
const seed = Number(process.argv[3] ?? EVENT_SIMULATION_SEED);
REGIMES.filter((regime) => only === undefined || regime.name.startsWith(only)).forEach((regime) => {
  const measured = simulate(regime, seed);
  const boards: [string, Readonly<Record<string, NodeState>>][] = hasRareCall(regime)
    ? [
        ["board, the call as a fan-out", solveOnBoard(regime, "fanout")],
        ["board, the call as a share", solveOnBoard(regime, "share")],
      ]
    : [["board", solveOnBoard(regime, "fanout")]];

  console.log(`\n${regime.name}: ${regime.about} ${String(regime.rps)} rps.`);
  regime.services.forEach((spec, index) => {
    const eventSimulation = measured.get(spec.id);
    if (!eventSimulation) return;
    // The entry answers the question. The other services show where the load went.
    const isEntry = index === 0;
    const cells = (
      name: string,
      eventSimulationValue: number,
      read: (state: NodeState) => number,
      show: (value: number) => string,
    ): string =>
      `  ${spec.id.padEnd(6)} ${name.padEnd(8)} event simulation ${show(eventSimulationValue).padStart(8)}` +
      boards
        .map(([label, states]) => {
          const state = states[spec.id];
          return state
            ? `   ${label} ${show(read(state)).padStart(8)} (${difference(read(state), eventSimulationValue)})`
            : "";
        })
        .join("");

    console.log(cells("offered", eventSimulation.offeredRps, (state) => state.offeredRps, figure));
    if (!isEntry) return;
    console.log(
      cells(
        "answered",
        eventSimulation.answeredRps,
        (state) => state.offeredRps * (1 - state.errorRate),
        figure,
      ),
    );
    console.log(cells("errors", eventSimulation.errorRate, (state) => state.errorRate, percent));
    console.log(cells("p50 ms", eventSimulation.p50Ms, (state) => state.latencyP50Ms, figure));
    console.log(cells("p99 ms", eventSimulation.p99Ms, (state) => state.latencyP99Ms, figure));
  });

  if (regime.stall) {
    const entry = measured.get(regime.services[0]?.id ?? "");
    const stalled = measured.get(regime.stall.serviceId);
    console.log("  second   api answered   db offered");
    entry?.timeline.forEach((bucket, index) => {
      console.log(
        `  ${String(bucket.second).padStart(4)}-${String(bucket.second + 5).padEnd(4)} ${percent(bucket.answeredShare).padStart(9)}   ${figure(stalled?.timeline[index]?.offeredRps ?? 0).padStart(8)} rps`,
      );
    });
  }
});
