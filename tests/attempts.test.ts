import { beforeEach, describe, expect, it, vi } from "vitest";

import { createScenarioSeedDesign } from "@/design/new-design";
import { loadComponentRegistry, loadScenarioRegistry } from "@/registry/loader";
import { type Attempt, solveInputOf } from "@/scenario/attempt";
import { attemptsSlot } from "@/scenario/storage/attempts";
import { loadAttempts, recordAttempt } from "@/scenario/storage/attempts";
import { solve } from "@/simulation/solver";

/**
 * Storage in memory, the same shape `autosave.test.ts` uses and for the same
 * reason: the parse, the append and the per-record salvage are where the
 * decisions are, and mocking the module under test would exercise none of them.
 */
const stored = new Map<string, unknown>();

vi.mock("idb-keyval", () => ({
  get: (key: string) => Promise.resolve(stored.get(key)),
  set: (key: string, value: unknown) => {
    stored.set(key, value);
    return Promise.resolve();
  },
  del: (key: string) => {
    stored.delete(key);
    return Promise.resolve();
  },
}));

const COMPONENTS = loadComponentRegistry();
const SCENARIO_ID = "checkout.fan-out";
const SLOT = attemptsSlot(SCENARIO_ID);

const scenarioOrThrow = () => {
  const scenario = loadScenarioRegistry().get(SCENARIO_ID);
  if (!scenario) throw new Error(`the corpus should carry \`${SCENARIO_ID}\``);
  return scenario;
};

const attemptAt = (trafficFactor: number, submittedAt: number): Attempt => {
  const scenario = scenarioOrThrow();

  return {
    design: createScenarioSeedDesign(() => "design-id", scenario),
    workload: scenario.workload,
    trafficFactor,
    registryVersion: "test",
    submittedAt,
  };
};

beforeEach(() => {
  stored.clear();
  vi.restoreAllMocks();
});

describe("recording an attempt", () => {
  it("finds nothing before anything is submitted", async () => {
    expect(await loadAttempts(SLOT)).toEqual([]);
  });

  it("survives the reload", async () => {
    await recordAttempt(SLOT, attemptAt(4, 1_000));

    // Read back through the parse rather than from the returned value, which is
    // the half that could pass while storage was broken.
    const [restored] = await loadAttempts(SLOT);

    expect(restored?.trafficFactor).toBe(4);
    expect(restored?.submittedAt).toBe(1_000);
    expect(restored?.design.nodes).toHaveLength(4);
  });

  it("appends rather than replaces, oldest first", async () => {
    await recordAttempt(SLOT, attemptAt(1, 1_000));
    await recordAttempt(SLOT, attemptAt(8, 2_000));

    expect((await loadAttempts(SLOT)).map((each) => each.submittedAt)).toEqual([1_000, 2_000]);
  });

  it("keys apart from the scenario's work in progress", async () => {
    // `sdc:scenario:<id>` is the autosave slot. Sharing it would make every
    // debounced save a rewrite of the whole history, and the first attempt
    // would overwrite the design you were still editing.
    expect(attemptsSlot(SCENARIO_ID)).not.toBe(`sdc:scenario:${SCENARIO_ID}`);
  });

  it("keys apart from another scenario", async () => {
    await recordAttempt(SLOT, attemptAt(1, 1_000));

    expect(await loadAttempts(attemptsSlot("feed.read-path"))).toEqual([]);
  });
});

describe("an attempt read back", () => {
  it("re-solves to the figures it was submitted with", async () => {
    // The property the whole design rests on: an attempt stores a design and
    // never a result, which is only safe because `solve()` is pure. Storing the
    // numbers would be the first place a saved figure and a computed one could
    // disagree — and the saved one is the one nobody recomputes to check.
    const attempt = attemptAt(8, 1_000);
    const atSubmission = solve(solveInputOf(attempt), { components: COMPONENTS });

    await recordAttempt(SLOT, attempt);
    const [restored] = await loadAttempts(SLOT);
    if (!restored) throw new Error("the attempt should have been stored");

    const reSolved = solve(solveInputOf(restored), { components: COMPONENTS });

    expect(reSolved.system).toEqual(atSubmission.system);
    // Not a vacuous pass on a design that does nothing: this is the one that
    // comes apart at 8x, so the figures being equal is a real claim.
    expect(reSolved.system.errorRate).toBeGreaterThan(0.5);
  });

  it("keeps the traffic factor, which the design cannot carry", async () => {
    // The workload is not part of the design (invariant 4) and the factor is
    // not part of the workload — it is the slider. An attempt that dropped it
    // would re-solve at 1x and report a healthy design the reader never saw.
    await recordAttempt(SLOT, attemptAt(8, 1_000));
    const [restored] = await loadAttempts(SLOT);
    if (!restored) throw new Error("the attempt should have been stored");

    const atOne = solve(
      { ...solveInputOf(restored), trafficFactor: 1 },
      { components: COMPONENTS },
    );

    expect(restored.trafficFactor).toBe(8);
    expect(solve(solveInputOf(restored), { components: COMPONENTS }).system.p99).not.toBe(
      atOne.system.p99,
    );
  });
});

describe("attempts that no longer parse", () => {
  it("keeps the ones that still do", async () => {
    // The opposite of `restoreDocument`, deliberately. That refuses a whole
    // slot because it is loading the work you have open. This is a list of past
    // attempts, and throwing away four readable ones because the fifth is not
    // is a worse trade than losing the fifth.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await recordAttempt(SLOT, attemptAt(1, 1_000));
    stored.set(SLOT, [{ design: "not a design" }, ...(stored.get(SLOT) as unknown[])]);

    const attempts = await loadAttempts(SLOT);

    expect(attempts).toHaveLength(1);
    expect(attempts[0]?.submittedAt).toBe(1_000);
    expect(warn).toHaveBeenCalled();
  });

  it("says so rather than losing history quietly", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    stored.set(SLOT, [{ nonsense: true }]);

    expect(await loadAttempts(SLOT)).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Dropped 1"));
  });

  it("ignores a slot that is not a list at all", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    stored.set(SLOT, { design: "wrong shape entirely" });

    expect(await loadAttempts(SLOT)).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("not a list"));
  });
});
