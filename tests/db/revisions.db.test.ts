import { Prisma } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { applyCommands } from "@/design/commands";
import { createSeedDesign } from "@/design/new-design";
import { saveDesign } from "@/design/storage/designs";
import {
  appendRevisions,
  designAtRevision,
  listRevisions,
  type NewRevision,
  revisionWindow,
} from "@/design/storage/revisions";
import { loadComponentRegistry } from "@/registry/loader";
import { getPrisma } from "@/shared/infra/prisma";

import type { Design } from "@/design/design";
import type { Command } from "@/design/history";

/**
 * The persisted history, against a real Postgres — same gate as
 * `designs.db.test.ts`: `pnpm exec prisma dev` then `pnpm test:db`.
 *
 * Not mocked, for the same reason that file gives. The claims here are that a
 * position is unique per design, that a cascade takes the log with its design,
 * and that a viewer's rows come back with no author on them — all three are
 * things only the database can settle.
 */

loadComponentRegistry();

const prisma = getPrisma();

const createUser = async (email: string) => prisma.user.create({ data: { email, name: email } });

/** Distinct ids, so a design's nodes do not collide across fixtures. */
const counter = { next: 0 };
const uniqueSuffix = () => (counter.next++).toString();
const seed = (): Design => createSeedDesign(() => `node-${uniqueSuffix()}`);

const scaleTo = (nodeId: string, replicas: number): Command => ({
  op: "setReplicas",
  nodeId,
  replicas,
});

interface Run {
  revisions: NewRevision[];
  before: Design[];
  final: Design;
}

/**
 * A run of `setReplicas` on the same node, plus the design before each one —
 * which is what `appendRevisions` needs for its snapshot rows, and what a
 * caller already has from the replay it just did.
 */
const runOf = (start: Design, count: number, from = 1) => {
  const nodeId = start.nodes[0]?.id ?? "";

  const run = Array.from({ length: count }, (_, step) => from + step).reduce<Run>(
    (accumulated, replicas) => {
      const command = scaleTo(nodeId, replicas);
      return {
        revisions: [
          ...accumulated.revisions,
          { command, label: `scaled to ${replicas.toString()}` },
        ],
        before: [...accumulated.before, accumulated.final],
        final: applyCommands(accumulated.final, [command]).design,
      };
    },
    { revisions: [], before: [], final: start },
  );

  return { ...run, nodeId };
};

const designWithLog = async (count: number) => {
  const user = await createUser(`author-${uniqueSuffix()}@example.test`);
  const design = seed();
  const saved = await saveDesign({ userId: user.id, design });
  if (saved === null) throw new Error("expected the fixture design to save");

  const run = runOf(saved.design, count);
  await appendRevisions(prisma, saved.id, user.id, run.revisions, run.before);

  return { userId: user.id, designId: saved.id, created: saved.design, ...run };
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

describe("appendRevisions", () => {
  it("numbers from 1 and keeps going across separate calls", async () => {
    const { designId, userId, final } = await designWithLog(3);

    const second = runOf(final, 2, 4);
    const tip = await appendRevisions(prisma, designId, userId, second.revisions, second.before);

    expect(tip).toBe(5);
    const positions = await prisma.designRevision.findMany({
      where: { designId },
      orderBy: { logPosition: "asc" },
      select: { logPosition: true },
    });
    expect(positions.map((row) => row.logPosition)).toEqual([1, 2, 3, 4, 5]);
  });

  /**
   * The constraint that makes a session's numbering safe. Two editors who both
   * loaded at the same tip collide here rather than silently interleaving, which
   * is the outcome `docs/MILESTONE-16.md` chose for this phase — Phase 17 owns
   * concurrent assignment, and this is what makes it visible rather than
   * corrupting.
   */
  it("refuses a duplicate position", async () => {
    const { designId, userId, created } = await designWithLog(2);

    await expect(
      prisma.designRevision.create({
        data: {
          designId,
          logPosition: 2,
          authorId: userId,
          command: { op: "setReplicas", nodeId: created.nodes[0]?.id ?? "", replicas: 9 },
          label: "a second entry two",
        },
      }),
    ).rejects.toThrow();
  });

  it("writes a snapshot on position 1 and every fiftieth, and nowhere else", async () => {
    const { designId } = await designWithLog(60);

    // `DbNull` is an absent column; a JSON `null` stored in one is `JsonNull`.
    // Prisma makes you say which, and only the first is what "no snapshot" means.
    const withSnapshot = await prisma.designRevision.findMany({
      where: { designId, snapshot: { not: Prisma.DbNull } },
      orderBy: { logPosition: "asc" },
      select: { logPosition: true },
    });

    expect(withSnapshot.map((row) => row.logPosition)).toEqual([1, 50]);
  });

  it("goes with its design, rather than outliving it", async () => {
    const { designId } = await designWithLog(3);

    await prisma.design.delete({ where: { id: designId } });

    expect(await prisma.designRevision.count({ where: { designId } })).toBe(0);
  });

  /**
   * Deleting an account takes that account's own designs with it, but a
   * revision they authored on someone else's design has to survive — cascading
   * would shorten a history that is not theirs.
   */
  it("survives its author's account, with the author cleared", async () => {
    const owner = await createUser("owner@example.test");
    const editor = await createUser("editor@example.test");
    const saved = await saveDesign({ userId: owner.id, design: seed() });
    if (saved === null) throw new Error("expected the fixture design to save");

    const run = runOf(saved.design, 2);
    await appendRevisions(prisma, saved.id, editor.id, run.revisions, run.before);

    await prisma.user.delete({ where: { id: editor.id } });

    const rows = await prisma.designRevision.findMany({ where: { designId: saved.id } });
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.authorId === null)).toBe(true);
  });
});

describe("designAtRevision", () => {
  it("reconstructs the design as created at position 0", async () => {
    const { designId, created } = await designWithLog(5);

    expect(await designAtRevision(designId, 0)).toEqual(created);
  });

  it("reconstructs any point in the log", async () => {
    const { designId, nodeId } = await designWithLog(5);

    const at = async (position: number) =>
      (await designAtRevision(designId, position)).nodes.find((node) => node.id === nodeId)
        ?.replicas;

    expect(await at(1)).toBe(1);
    expect(await at(3)).toBe(3);
    expect(await at(5)).toBe(5);
  });

  /**
   * Crossing a snapshot is where a convention error shows up. This file's
   * snapshot holds the design BEFORE its own entry — the opposite of the
   * store's — so replay has to include that entry's own command. Read the other
   * way, every design past position 50 comes back one command stale.
   */
  it("replays correctly across a snapshot", async () => {
    const { designId, nodeId } = await designWithLog(60);

    const at = async (position: number) =>
      (await designAtRevision(designId, position)).nodes.find((node) => node.id === nodeId)
        ?.replicas;

    expect(await at(49)).toBe(49);
    expect(await at(50)).toBe(50);
    expect(await at(51)).toBe(51);
  });
});

describe("revisionWindow", () => {
  it("hands back the whole log when it is shorter than the window", async () => {
    const { designId, created } = await designWithLog(5);

    const window = await revisionWindow(designId, true);

    expect(window?.total).toBe(5);
    expect(window?.entries.map((entry) => entry.logPosition)).toEqual([1, 2, 3, 4, 5]);
    expect(window?.base).toEqual(created);
  });

  /**
   * The point of a window: the store copies `history` on every dispatch, so it
   * gets a bounded slice and a resolved `base` rather than the whole log.
   */
  it("bounds a long log, with a base that matches where the slice starts", async () => {
    const { designId, nodeId } = await designWithLog(60);

    const window = await revisionWindow(designId, true, 10);

    expect(window?.total).toBe(60);
    expect(window?.entries).toHaveLength(10);
    expect(window?.entries[0]?.logPosition).toBe(51);
    // `base` is the design before entry 51, which is entry 50's result.
    expect(window?.base.nodes.find((node) => node.id === nodeId)?.replicas).toBe(50);
  });

  it("is null for a design nobody has edited", async () => {
    const user = await createUser("unedited@example.test");
    const saved = await saveDesign({ userId: user.id, design: seed() });
    if (saved === null) throw new Error("expected the fixture design to save");

    expect(await revisionWindow(saved.id, true)).toBeNull();
  });
});

describe("listRevisions", () => {
  it("pages backwards from the tip", async () => {
    const { designId } = await designWithLog(10);

    const newest = await listRevisions(designId, true, { take: 4 });
    expect(newest.map((entry) => entry.logPosition)).toEqual([10, 9, 8, 7]);

    const older = await listRevisions(designId, true, { take: 4, before: 7 });
    expect(older.map((entry) => entry.logPosition)).toEqual([6, 5, 4, 3]);
  });

  it("names the author for a reader entitled to it", async () => {
    const { designId } = await designWithLog(2);

    const entries = await listRevisions(designId, true);

    expect(entries[0]?.author?.name).toMatch(/^author-/);
  });

  /**
   * The disclosure decision, enforced where it cannot be undone by a UI
   * mistake: the names are not in the payload at all. `docs/MILESTONE-16.md`
   * step 0 — a public design must not publish the list of everyone who edited
   * it.
   */
  it("omits the author entirely for a reader who is not", async () => {
    const { designId } = await designWithLog(2);

    const entries = await listRevisions(designId, false);

    expect(entries).toHaveLength(2);
    expect(entries.every((entry) => entry.author === null)).toBe(true);
  });
});
