import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createScenarioSeedDesign } from "@/design/new-design";
import { getScenarioDesign, saveScenarioDesign } from "@/design/storage/designs";
import { loadComponentRegistry, loadScenarioRegistry } from "@/registry/loader";
import { type Attempt, solveInputOf } from "@/scenario/attempt";
import { loadAttempts, recordAttempt } from "@/scenario/storage/attempts";
import { getPrisma } from "@/shared/infra/prisma";
import { solve } from "@/simulation/solver";

/**
 * Integration tests against a real Postgres — `tests/db/designs.db.test.ts`'s
 * own rationale applies here unchanged: a mocked Prisma only asserts the shape
 * of a query, and the claims worth proving (per-user isolation, per-record
 * salvage, the append) need the real thing.
 *
 * The predecessor of this file mocked `idb-keyval` in memory, the same shape
 * `autosave.test.ts` still does for the local half of storage that remains.
 * That shape stopped applying the moment attempts moved to Postgres
 * (`docs/MILESTONE-9.md`, Phase 9) — there is no module boundary left here
 * thin enough to fake convincingly.
 */

const prisma = getPrisma();
const COMPONENTS = loadComponentRegistry();
const SCENARIO_ID = "checkout.fan-out";

const createUser = async (email: string) => prisma.user.create({ data: { email, name: email } });

const scenarioOrThrow = () => {
  const scenario = loadScenarioRegistry().get(SCENARIO_ID);
  if (!scenario) throw new Error(`the corpus should carry \`${SCENARIO_ID}\``);
  return scenario;
};

const attemptAt = (trafficFactor: number, submittedAt: number): Attempt => {
  const scenario = scenarioOrThrow();

  return {
    design: createScenarioSeedDesign(() => crypto.randomUUID(), scenario),
    workload: scenario.workload,
    trafficFactor,
    registryVersion: "test",
    submittedAt,
  };
};

beforeEach(async () => {
  await prisma.attempt.deleteMany();
  await prisma.design.deleteMany();
  await prisma.user.deleteMany();
});

afterAll(async () => {
  await prisma.attempt.deleteMany();
  await prisma.design.deleteMany();
  await prisma.user.deleteMany();
  await prisma.$disconnect();
});

describe("recording an attempt", () => {
  it("finds nothing before anything is submitted", async () => {
    const alice = await createUser("alice@example.test");
    expect(await loadAttempts(alice.id, SCENARIO_ID)).toEqual([]);
  });

  it("survives the reload", async () => {
    const alice = await createUser("alice@example.test");
    await recordAttempt(alice.id, SCENARIO_ID, attemptAt(4, 1_000));

    // Read back through the parse rather than from the returned value, which is
    // the half that could pass while storage was broken.
    const [restored] = await loadAttempts(alice.id, SCENARIO_ID);

    expect(restored?.trafficFactor).toBe(4);
    expect(restored?.submittedAt).toBe(1_000);
    expect(restored?.design.nodes).toHaveLength(4);
  });

  it("appends rather than replaces, oldest first", async () => {
    const alice = await createUser("alice@example.test");
    await recordAttempt(alice.id, SCENARIO_ID, attemptAt(1, 1_000));
    await recordAttempt(alice.id, SCENARIO_ID, attemptAt(8, 2_000));

    expect((await loadAttempts(alice.id, SCENARIO_ID)).map((each) => each.submittedAt)).toEqual([
      1_000, 2_000,
    ]);
  });

  it("keys apart from another user", async () => {
    const alice = await createUser("alice@example.test");
    const bob = await createUser("bob@example.test");
    await recordAttempt(alice.id, SCENARIO_ID, attemptAt(1, 1_000));

    expect(await loadAttempts(bob.id, SCENARIO_ID)).toEqual([]);
  });

  it("keys apart from another scenario", async () => {
    const alice = await createUser("alice@example.test");
    await recordAttempt(alice.id, SCENARIO_ID, attemptAt(1, 1_000));

    expect(await loadAttempts(alice.id, "feed.read-path")).toEqual([]);
  });

  it("shares no row with the scenario's own work in progress", async () => {
    // The reason the two are separate tables, proved rather than merely
    // asserted: recording an attempt must not disturb the in-progress design
    // beside it, or vice versa (`docs/MILESTONE-9.md`).
    const alice = await createUser("alice@example.test");
    const scenario = scenarioOrThrow();
    const progress = createScenarioSeedDesign(() => "progress-design", scenario);

    await saveScenarioDesign({ userId: alice.id, scenarioId: SCENARIO_ID, design: progress });
    await recordAttempt(alice.id, SCENARIO_ID, attemptAt(1, 1_000));

    expect((await getScenarioDesign(alice.id, SCENARIO_ID))?.design.id).toBe(progress.id);
    expect(await loadAttempts(alice.id, SCENARIO_ID)).toHaveLength(1);
  });
});

describe("an attempt read back", () => {
  it("re-solves to the figures it was submitted with", async () => {
    // The property the whole design rests on: an attempt stores a design and
    // never a result, which is only safe because `solve()` is pure. Storing the
    // numbers would be the first place a saved figure and a computed one could
    // disagree — and the saved one is the one nobody recomputes to check.
    const alice = await createUser("alice@example.test");
    const attempt = attemptAt(8, 1_000);
    const atSubmission = solve(solveInputOf(attempt), { components: COMPONENTS });

    await recordAttempt(alice.id, SCENARIO_ID, attempt);
    const [restored] = await loadAttempts(alice.id, SCENARIO_ID);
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
    const alice = await createUser("alice@example.test");
    await recordAttempt(alice.id, SCENARIO_ID, attemptAt(8, 1_000));
    const [restored] = await loadAttempts(alice.id, SCENARIO_ID);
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
    const alice = await createUser("alice@example.test");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    await recordAttempt(alice.id, SCENARIO_ID, attemptAt(1, 1_000));
    await prisma.attempt.create({
      data: { userId: alice.id, scenarioId: SCENARIO_ID, attempt: { design: "not a design" } },
    });

    const attempts = await loadAttempts(alice.id, SCENARIO_ID);

    expect(attempts).toHaveLength(1);
    expect(attempts[0]?.submittedAt).toBe(1_000);
    expect(warn).toHaveBeenCalled();

    warn.mockRestore();
  });

  it("says so rather than losing history quietly", async () => {
    const alice = await createUser("alice@example.test");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    await prisma.attempt.create({
      data: { userId: alice.id, scenarioId: SCENARIO_ID, attempt: { nonsense: true } },
    });

    expect(await loadAttempts(alice.id, SCENARIO_ID)).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Dropped 1"));

    warn.mockRestore();
  });
});
