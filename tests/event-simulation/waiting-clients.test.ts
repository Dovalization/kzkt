import { describe, expect, it } from "vitest";

import { REGIMES } from "./regimes";
import { EVENT_SIMULATION_SEED, simulate } from "./simulate";

import type { Regime } from "./regimes";
import type { Measured, WaitingClients } from "./simulate";

/**
 * Clients that wait for an answer, against the open arrivals that the board assumes.
 * `docs/reference/MODEL.md` §9.6 has the table, and these are three of its findings.
 */

const regimeNamed = (name: string): Regime => {
  const regime = REGIMES.find((each) => each.name === name);
  if (!regime) throw new Error(`no design ${name}`);
  return regime;
};

const entryOf = (regime: Regime, waitingClients?: WaitingClients): Measured => {
  const entry = simulate(regime, EVENT_SIMULATION_SEED, waitingClients).get(
    regime.services[0]?.id ?? "",
  );
  if (!entry) throw new Error(`${regime.name} has no entry`);
  return entry;
};

describe("clients that wait for an answer (MODEL.md §9.6)", () => {
  it("get the answered rate of open arrivals, and turn the errors into a wait", () => {
    const overRate = regimeNamed("over-rate");
    const open = entryOf(overRate);
    const waiting = entryOf(overRate, { population: 403, thinkMs: 100 });

    expect(Math.abs(waiting.answeredRps / open.answeredRps - 1)).toBeLessThan(0.01);
    expect(open.errorRate).toBeGreaterThan(0.15);
    expect(waiting.errorRate).toBeLessThan(0.01);
  });

  it("fail as open arrivals do once more of them wait than the entry holds", () => {
    const heldSlots = regimeNamed("held-slots");

    expect(entryOf(heldSlots, { population: 552, thinkMs: 100 }).errorRate).toBeLessThan(0.01);
    expect(entryOf(heldSlots, { population: 1002, thinkMs: 1000 }).errorRate).toBeGreaterThan(0.5);
  });

  it("recover from a stall that open arrivals never recover from, when they are few", () => {
    const stall = regimeNamed("stall");

    expect(entryOf(stall).errorRate).toBeGreaterThan(0.99);
    expect(entryOf(stall, { population: 239, thinkMs: 100 }).errorRate).toBeLessThan(0.01);
  });
});
