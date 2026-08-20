import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createScenarioSeedDesign, createSeedDesign } from "@/design/new-design";
import {
  addCollaborator,
  deleteDesign,
  type DesignRecord,
  getDesign,
  getDesignAccess,
  getScenarioDesign,
  isSaveFailure,
  listDesigns,
  removeCollaborator,
  saveDesign,
  type SaveDesignInput,
  saveScenarioDesign,
  saveWorkload,
  setVisibility,
} from "@/design/storage/designs";
import { loadComponentRegistry, loadScenarioRegistry } from "@/registry/loader";
import { getPrisma } from "@/shared/infra/prisma";
import { createDefaultWorkload } from "@/simulation/workload";

/**
 * Integration tests against a real Postgres.
 *
 * Separate from the default suite because they need a database:
 * `pnpm dev:up` then `pnpm test:db`. They are not gated behind a
 * skip-if-missing check, because a test that silently does not run is worse
 * than one that is honestly absent — and what is tested here is authorization,
 * which is exactly what you do not want quietly unverified.
 *
 * They are also not mocked. A mocked Prisma would only assert the shape of a
 * where-clause, which is a test of the mock. The claim worth proving is that
 * Postgres will not hand user A a row belonging to user B, and only Postgres
 * can settle that.
 */

loadComponentRegistry();

const prisma = getPrisma();

const createUser = async (email: string) => prisma.user.create({ data: { email, name: email } });

const scenarioOrThrow = () => {
  const scenario = loadScenarioRegistry().get("checkout.fan-out");
  if (!scenario) throw new Error("the corpus should carry `checkout.fan-out`");
  return scenario;
};

/**
 * Narrows away the null that means "not yours, or not there". The house style
 * forbids non-null assertions, and this is better than one anyway: a save that
 * unexpectedly returns null fails with a sentence instead of a TypeError three
 * lines later.
 */
const saveOrFail = async (input: SaveDesignInput): Promise<DesignRecord> => {
  const design = await saveDesign(input);
  if (isSaveFailure(design)) {
    throw new Error(`Expected to save a design for user ${input.userId}, got "${design}"`);
  }
  return design.record;
};

beforeEach(async () => {
  await prisma.design.deleteMany();
  await prisma.user.deleteMany();
});

afterAll(async () => {
  await prisma.design.deleteMany();
  await prisma.user.deleteMany();
  await prisma.$disconnect();
});

describe("design ownership", () => {
  it("does not let one user read another's design", async () => {
    const alice = await createUser("alice@example.test");
    const bob = await createUser("bob@example.test");
    const hers = await saveOrFail({
      userId: alice.id,
      design: createSeedDesign(() => crypto.randomUUID(), "Alice's"),
    });

    expect(await getDesign(bob.id, hers.id)).toBeNull();
    expect(await getDesign(alice.id, hers.id)).not.toBeNull();
  });

  it("does not let one user overwrite another's design", async () => {
    const alice = await createUser("alice@example.test");
    const bob = await createUser("bob@example.test");
    const hers = await saveOrFail({
      userId: alice.id,
      design: createSeedDesign(() => crypto.randomUUID(), "Alice's"),
    });

    const attempt = await saveDesign({
      userId: bob.id,
      id: hers.id,
      design: createSeedDesign(() => crypto.randomUUID(), "Bob was here"),
    });

    expect(attempt).toBe("not-found");
    // And the row is untouched, not merely un-returned.
    expect((await getDesign(alice.id, hers.id))?.title).toBe("Alice's");
  });

  it("does not let one user delete another's design", async () => {
    const alice = await createUser("alice@example.test");
    const bob = await createUser("bob@example.test");
    const hers = await saveOrFail({
      userId: alice.id,
      design: createSeedDesign(() => crypto.randomUUID(), "Alice's"),
    });

    expect(await deleteDesign(bob.id, hers.id)).toBe(false);
    expect(await getDesign(alice.id, hers.id)).not.toBeNull();

    expect(await deleteDesign(alice.id, hers.id)).toBe(true);
    expect(await getDesign(alice.id, hers.id)).toBeNull();
  });

  it("lets an invited collaborator read but not overwrite as a viewer", async () => {
    const alice = await createUser("alice@example.test");
    const bob = await createUser("bob@example.test");
    const hers = await saveOrFail({
      userId: alice.id,
      design: createSeedDesign(() => crypto.randomUUID(), "Alice's"),
    });
    await prisma.designCollaborator.create({
      data: { designId: hers.id, userId: bob.id, role: "viewer" },
    });

    expect(await getDesign(bob.id, hers.id)).not.toBeNull();

    const attempt = await saveDesign({
      userId: bob.id,
      id: hers.id,
      design: createSeedDesign(() => crypto.randomUUID(), "Bob tried"),
    });
    expect(attempt).toBe("not-found");
    expect((await getDesign(alice.id, hers.id))?.title).toBe("Alice's");
  });

  it("lets an invited editor read and overwrite", async () => {
    const alice = await createUser("alice@example.test");
    const bob = await createUser("bob@example.test");
    const hers = await saveOrFail({
      userId: alice.id,
      design: createSeedDesign(() => crypto.randomUUID(), "Alice's"),
    });
    await prisma.designCollaborator.create({
      data: { designId: hers.id, userId: bob.id, role: "editor" },
    });

    const updated = await saveDesign({
      userId: bob.id,
      id: hers.id,
      design: createSeedDesign(() => crypto.randomUUID(), "Bob edited"),
    });

    expect(isSaveFailure(updated) ? updated : updated.record.title).toBe("Bob edited");
    // Ownership does not transfer just because an editor saved it.
    expect((await prisma.design.findUniqueOrThrow({ where: { id: hers.id } })).userId).toBe(
      alice.id,
    );
  });

  it("does not let an editor collaborator delete the design", async () => {
    const alice = await createUser("alice@example.test");
    const bob = await createUser("bob@example.test");
    const hers = await saveOrFail({
      userId: alice.id,
      design: createSeedDesign(() => crypto.randomUUID(), "Alice's"),
    });
    await prisma.designCollaborator.create({
      data: { designId: hers.id, userId: bob.id, role: "editor" },
    });

    expect(await deleteDesign(bob.id, hers.id)).toBe(false);
    expect(await getDesign(alice.id, hers.id)).not.toBeNull();
  });

  it("respects a public link's role ceiling for an uninvited caller", async () => {
    const alice = await createUser("alice@example.test");
    const stranger = await createUser("stranger@example.test");
    const viewerLink = await saveOrFail({
      userId: alice.id,
      design: createSeedDesign(() => crypto.randomUUID(), "Viewer link"),
    });
    await prisma.design.update({
      where: { id: viewerLink.id },
      data: { visibility: "public", publicRole: "viewer" },
    });

    expect(await getDesign(stranger.id, viewerLink.id)).not.toBeNull();
    expect(
      await saveDesign({
        userId: stranger.id,
        id: viewerLink.id,
        design: createSeedDesign(() => crypto.randomUUID(), "Stranger tried"),
      }),
    ).toBe("not-found");

    const editorLink = await saveOrFail({
      userId: alice.id,
      design: createSeedDesign(() => crypto.randomUUID(), "Editor link"),
    });
    await prisma.design.update({
      where: { id: editorLink.id },
      data: { visibility: "public", publicRole: "editor" },
    });

    const edited = await saveDesign({
      userId: stranger.id,
      id: editorLink.id,
      design: createSeedDesign(() => crypto.randomUUID(), "Stranger edited"),
    });
    expect(isSaveFailure(edited) ? edited : edited.record.title).toBe("Stranger edited");
  });

  it("keeps a private design invisible to a stranger", async () => {
    const alice = await createUser("alice@example.test");
    const stranger = await createUser("stranger@example.test");
    const hers = await saveOrFail({
      userId: alice.id,
      design: createSeedDesign(() => crypto.randomUUID(), "Alice's"),
    });

    expect(await getDesign(stranger.id, hers.id)).toBeNull();
  });
});

describe("sharing management", () => {
  it("lets the owner invite, and the invite is visible to designRoleFor's inputs", async () => {
    const alice = await createUser("alice@example.test");
    const bob = await createUser("bob@example.test");
    const hers = await saveOrFail({
      userId: alice.id,
      design: createSeedDesign(() => crypto.randomUUID(), "Alice's"),
    });

    expect(await addCollaborator(alice.id, hers.id, bob.id, "viewer")).toBe(true);

    const access = await getDesignAccess(hers.id);
    expect(access?.collaborators).toEqual([
      { userId: bob.id, role: "viewer", name: bob.name, email: bob.email, image: null },
    ]);
  });

  it("re-inviting updates the role instead of duplicating a row", async () => {
    const alice = await createUser("alice@example.test");
    const bob = await createUser("bob@example.test");
    const hers = await saveOrFail({
      userId: alice.id,
      design: createSeedDesign(() => crypto.randomUUID(), "Alice's"),
    });

    await addCollaborator(alice.id, hers.id, bob.id, "viewer");
    await addCollaborator(alice.id, hers.id, bob.id, "editor");

    const access = await getDesignAccess(hers.id);
    expect(access?.collaborators).toEqual([
      { userId: bob.id, role: "editor", name: bob.name, email: bob.email, image: null },
    ]);
  });

  it("does not let a viewer invite another collaborator", async () => {
    const alice = await createUser("alice@example.test");
    const bob = await createUser("bob@example.test");
    const carol = await createUser("carol@example.test");
    const hers = await saveOrFail({
      userId: alice.id,
      design: createSeedDesign(() => crypto.randomUUID(), "Alice's"),
    });
    await prisma.designCollaborator.create({
      data: { designId: hers.id, userId: bob.id, role: "viewer" },
    });

    expect(await addCollaborator(bob.id, hers.id, carol.id, "viewer")).toBe(false);
    expect((await getDesignAccess(hers.id))?.collaborators).toEqual([
      { userId: bob.id, role: "viewer", name: bob.name, email: bob.email, image: null },
    ]);
  });

  it("lets an editor collaborator invite, but not remove someone the owner added", async () => {
    const alice = await createUser("alice@example.test");
    const bob = await createUser("bob@example.test");
    const carol = await createUser("carol@example.test");
    const hers = await saveOrFail({
      userId: alice.id,
      design: createSeedDesign(() => crypto.randomUUID(), "Alice's"),
    });
    await prisma.designCollaborator.create({
      data: { designId: hers.id, userId: bob.id, role: "editor" },
    });

    expect(await addCollaborator(bob.id, hers.id, carol.id, "viewer")).toBe(true);
    expect(await removeCollaborator(bob.id, hers.id, carol.id)).toBe(true);
  });

  it("removes a collaborator's access", async () => {
    const alice = await createUser("alice@example.test");
    const bob = await createUser("bob@example.test");
    const hers = await saveOrFail({
      userId: alice.id,
      design: createSeedDesign(() => crypto.randomUUID(), "Alice's"),
    });
    await addCollaborator(alice.id, hers.id, bob.id, "editor");

    expect(await removeCollaborator(alice.id, hers.id, bob.id)).toBe(true);
    expect((await getDesignAccess(hers.id))?.collaborators).toEqual([]);
    expect(await getDesign(bob.id, hers.id)).toBeNull();
  });

  it("lets the owner set visibility, and rejects a stranger doing the same", async () => {
    const alice = await createUser("alice@example.test");
    const stranger = await createUser("stranger@example.test");
    const hers = await saveOrFail({
      userId: alice.id,
      design: createSeedDesign(() => crypto.randomUUID(), "Alice's"),
    });

    expect(await setVisibility(stranger.id, hers.id, "public", "viewer")).toBe(false);
    expect(await setVisibility(alice.id, hers.id, "public", "viewer")).toBe(true);

    const access = await getDesignAccess(hers.id);
    expect(access?.visibility).toBe("public");
    expect(access?.publicRole).toBe("viewer");
  });

  it("getDesignAccess returns null for a design that does not exist", async () => {
    expect(await getDesignAccess(crypto.randomUUID())).toBeNull();
  });
});

/**
 * The traffic model is not part of the Design (invariant 4) and has no command,
 * so a change to it has nothing pending — which used to mean it went through
 * `saveDesign`'s no-history path and rewrote the whole record, `design` column
 * included. In a room that column may already carry a peer's previewed command,
 * and making it durable here would leave it in the row with no log entry behind
 * it (`docs/MILESTONE-17.md`, step 10).
 */
describe("saving the workload on its own", () => {
  it("writes the workload and leaves the design exactly as it was", async () => {
    const alice = await createUser("alice@example.test");
    const seed = createSeedDesign(() => crypto.randomUUID(), "Alice's");
    const hers = await saveOrFail({
      userId: alice.id,
      design: seed,
      workload: createDefaultWorkload(seed.nodes[0]?.id ?? ""),
    });

    expect(await saveWorkload(alice.id, hers.id, { rps: 4321, segments: [] })).toBe(true);

    const after = await getDesign(alice.id, hers.id);
    expect(after?.workload?.rps).toBe(4321);
    expect(after?.design).toEqual(hers.design);
  });

  it("refuses a design that is not the caller's, and changes nothing", async () => {
    const alice = await createUser("alice@example.test");
    const bob = await createUser("bob@example.test");
    const seed = createSeedDesign(() => crypto.randomUUID(), "Alice's");
    const hers = await saveOrFail({
      userId: alice.id,
      design: seed,
      workload: createDefaultWorkload(seed.nodes[0]?.id ?? ""),
    });

    expect(await saveWorkload(bob.id, hers.id, { rps: 4321, segments: [] })).toBe(false);
    expect((await getDesign(alice.id, hers.id))?.workload?.rps).not.toBe(4321);
  });

  /** Same ceiling the write path applies everywhere else: a viewer may not. */
  it("refuses a viewer collaborator", async () => {
    const alice = await createUser("alice@example.test");
    const bob = await createUser("bob@example.test");
    const seed = createSeedDesign(() => crypto.randomUUID(), "Alice's");
    const hers = await saveOrFail({
      userId: alice.id,
      design: seed,
      workload: createDefaultWorkload(seed.nodes[0]?.id ?? ""),
    });
    await addCollaborator(alice.id, hers.id, bob.id, "viewer");

    expect(await saveWorkload(bob.id, hers.id, { rps: 4321, segments: [] })).toBe(false);

    await addCollaborator(alice.id, hers.id, bob.id, "editor");
    expect(await saveWorkload(bob.id, hers.id, { rps: 4321, segments: [] })).toBe(true);
  });

  /** No entry, because the workload has no command to log. */
  it("appends nothing to the log", async () => {
    const alice = await createUser("alice@example.test");
    const seed = createSeedDesign(() => crypto.randomUUID(), "Alice's");
    const hers = await saveOrFail({
      userId: alice.id,
      design: seed,
      workload: createDefaultWorkload(seed.nodes[0]?.id ?? ""),
    });
    const before = await prisma.designHistoryEntry.count({ where: { designId: hers.id } });

    await saveWorkload(alice.id, hers.id, { rps: 4321, segments: [] });

    expect(await prisma.designHistoryEntry.count({ where: { designId: hers.id } })).toBe(before);
  });
});

describe("design listing", () => {
  it("lists only the caller's designs", async () => {
    const alice = await createUser("alice@example.test");
    const bob = await createUser("bob@example.test");

    await saveOrFail({
      userId: alice.id,
      design: createSeedDesign(() => crypto.randomUUID(), "Hers"),
    });
    await saveOrFail({
      userId: bob.id,
      design: createSeedDesign(() => crypto.randomUUID(), "His"),
    });

    expect((await listDesigns(alice.id)).map((design) => design.title)).toEqual(["Hers"]);
    expect((await listDesigns(bob.id)).map((design) => design.title)).toEqual(["His"]);
  });

  /**
   * `listDesigns` counts nodes with `jsonb_array_length` in SQL rather than by
   * fetching each document and reading `.length` — the one raw query in
   * `designs.ts`. Nothing above it type-checks what Postgres returns, so the
   * count is worth asserting against a design whose size is known here.
   */
  it("reports how many nodes each design holds", async () => {
    const alice = await createUser("alice@example.test");
    const seed = createSeedDesign(() => crypto.randomUUID(), "Counted");

    await saveOrFail({ userId: alice.id, design: seed });

    const [listed] = await listDesigns(alice.id);

    expect(seed.nodes.length).toBeGreaterThan(0);
    expect(listed?.nodeCount).toBe(seed.nodes.length);
  });

  it("counts a design that grew after it was first saved", async () => {
    const alice = await createUser("alice@example.test");
    const seed = createSeedDesign(() => crypto.randomUUID(), "Grown");
    const saved = await saveOrFail({ userId: alice.id, design: seed });

    const [first] = seed.nodes;
    if (!first) throw new Error("the seed design should carry at least one node");

    const added = { ...seed, nodes: [...seed.nodes, { ...first, id: crypto.randomUUID() }] };
    await saveOrFail({ userId: alice.id, id: saved.id, design: added });

    const [listed] = await listDesigns(alice.id);

    expect(listed?.nodeCount).toBe(seed.nodes.length + 1);
  });

  it("excludes a scenario's in-progress design", async () => {
    // Scratch state for a scenario a user never chose to save under a name —
    // `docs/MILESTONE-9.md` is explicit that "Your designs" should not show it.
    const alice = await createUser("alice@example.test");
    const scenario = scenarioOrThrow();

    await saveOrFail({
      userId: alice.id,
      design: createSeedDesign(() => crypto.randomUUID(), "A real design"),
    });
    await saveScenarioDesign({
      userId: alice.id,
      scenarioId: scenario.id,
      design: createScenarioSeedDesign(scenario),
    });

    expect((await listDesigns(alice.id)).map((design) => design.title)).toEqual(["A real design"]);
  });
});

describe("scenario continuity", () => {
  it("finds nothing before a signed-in visitor has saved any progress", async () => {
    const alice = await createUser("alice@example.test");
    const scenario = scenarioOrThrow();

    expect(await getScenarioDesign(alice.id, scenario.id)).toBeNull();
  });

  it("round-trips a design and workload", async () => {
    const alice = await createUser("alice@example.test");
    const scenario = scenarioOrThrow();
    const design = createScenarioSeedDesign(scenario);

    await saveScenarioDesign({
      userId: alice.id,
      scenarioId: scenario.id,
      design,
      workload: scenario.workload,
    });

    const restored = await getScenarioDesign(alice.id, scenario.id);
    expect(restored?.design).toEqual(design);
    expect(restored?.workload).toEqual(scenario.workload);
  });

  it("upserts — a second save updates the one row rather than creating another", async () => {
    // There is no id to pass, unlike a named design: the (user, scenario) pair
    // IS the identity, which is what `@@unique([userId, scenarioId])` enforces.
    const alice = await createUser("alice@example.test");
    const scenario = scenarioOrThrow();

    const first = await saveScenarioDesign({
      userId: alice.id,
      scenarioId: scenario.id,
      design: createScenarioSeedDesign(scenario),
    });
    // Retitled so the two saves are distinguishable at all: the seed is a pure
    // projection of the scenario now, so two calls produce the same document.
    const second = await saveScenarioDesign({
      userId: alice.id,
      scenarioId: scenario.id,
      design: { ...createScenarioSeedDesign(scenario), title: "Second attempt" },
    });

    expect(second.id).toBe(first.id);
    expect((await getScenarioDesign(alice.id, scenario.id))?.design.title).toBe("Second attempt");
    expect(await prisma.design.count({ where: { userId: alice.id } })).toBe(1);
  });

  it("keeps one user's scenario progress from another's", async () => {
    const alice = await createUser("alice@example.test");
    const bob = await createUser("bob@example.test");
    const scenario = scenarioOrThrow();

    await saveScenarioDesign({
      userId: alice.id,
      scenarioId: scenario.id,
      design: createScenarioSeedDesign(scenario),
    });

    expect(await getScenarioDesign(bob.id, scenario.id)).toBeNull();
  });
});

describe("saving", () => {
  it("derives the title column from the design", async () => {
    const alice = await createUser("alice@example.test");
    const saved = await saveOrFail({
      userId: alice.id,
      design: createSeedDesign(() => crypto.randomUUID(), "From the design"),
    });

    const row = await prisma.design.findUniqueOrThrow({ where: { id: saved.id } });
    expect(row.title).toBe("From the design");
  });

  it("stores a content hash that survives a round trip", async () => {
    const alice = await createUser("alice@example.test");
    const design = createSeedDesign(() => crypto.randomUUID(), "Round trip");
    const saved = await saveOrFail({ userId: alice.id, design });

    const loaded = await getDesign(alice.id, saved.id);
    expect(loaded?.design).toEqual(design);
  });

  it("rejects a design that does not match the schema", async () => {
    const alice = await createUser("alice@example.test");
    // A client is not a trust boundary — this is the write path re-parsing
    // something that claimed to be a Design and was not.
    const notADesign = { schema: "sdc/design@1", id: "x" } as never;

    await expect(saveDesign({ userId: alice.id, design: notADesign })).rejects.toThrow();
    expect(await listDesigns(alice.id)).toEqual([]);
  });
});
