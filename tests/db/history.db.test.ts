import { Prisma } from "@prisma/client";
import { applyCommands } from "kzkt/design/commands";
import { Design } from "kzkt/design/design";
import { createSeedDesign } from "kzkt/design/new-design";
import { revertCommand } from "kzkt/design/revert";
import { loadComponentRegistry } from "kzkt/registry/loader";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { getPrisma } from "@/shared/infra/prisma";
import { isSaveFailure, saveDesign } from "@/storage/design/designs";
import {
  appendHistory,
  commandsSince,
  designAtPosition,
  historyWindow,
  isRevertRefusal,
  listHistory,
  type NewHistoryEntry,
  revertPlan,
} from "@/storage/design/history";

import type { Command } from "kzkt/design/history";

/**
 * The persisted history, against a real Postgres — same gate as
 * `designs.db.test.ts`: `pnpm dev:up` then `pnpm test:db`.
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
  entries: NewHistoryEntry[];
  before: Design[];
  final: Design;
}

/**
 * A run of `setReplicas` on the same node, plus the design before each one —
 * which is what `appendHistory` needs for its snapshot rows, and what a
 * caller already has from the replay it just did.
 */
const runOf = (start: Design, count: number, from = 1) => {
  const nodeId = start.nodes[0]?.id ?? "";

  const run = Array.from({ length: count }, (_, step) => from + step).reduce<Run>(
    (accumulated, replicas) => {
      const command = scaleTo(nodeId, replicas);
      return {
        entries: [...accumulated.entries, { command, label: `scaled to ${replicas.toString()}` }],
        before: [...accumulated.before, accumulated.final],
        final: applyCommands(accumulated.final, [command]).design,
      };
    },
    { entries: [], before: [], final: start },
  );

  return { ...run, nodeId };
};

const designWithLog = async (count: number) => {
  const user = await createUser(`author-${uniqueSuffix()}@example.test`);
  const design = seed();
  const saved = await saveDesign({ userId: user.id, design });
  if (isSaveFailure(saved)) throw new Error("expected the fixture design to save");

  const run = runOf(saved.record.design, count);
  await appendHistory(prisma, saved.record.id, user.id, run.entries, run.before);

  return { userId: user.id, designId: saved.record.id, created: saved.record.design, ...run };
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

describe("appendHistory", () => {
  it("numbers from 1 and keeps going across separate calls", async () => {
    const { designId, userId, final } = await designWithLog(3);

    const second = runOf(final, 2, 4);
    const written = await appendHistory(prisma, designId, userId, second.entries, second.before);
    const tip = written.at(-1)?.logPosition;

    expect(tip).toBe(5);
    const positions = await prisma.designHistoryEntry.findMany({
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
      prisma.designHistoryEntry.create({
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
    const withSnapshot = await prisma.designHistoryEntry.findMany({
      where: { designId, snapshot: { not: Prisma.DbNull } },
      orderBy: { logPosition: "asc" },
      select: { logPosition: true },
    });

    expect(withSnapshot.map((row) => row.logPosition)).toEqual([1, 50]);
  });

  it("goes with its design, rather than outliving it", async () => {
    const { designId } = await designWithLog(3);

    await prisma.design.delete({ where: { id: designId } });

    expect(await prisma.designHistoryEntry.count({ where: { designId } })).toBe(0);
  });

  /**
   * Deleting an account takes that account's own designs with it, but an entry
   * they authored on someone else's design has to survive — cascading would
   * shorten a history that is not theirs.
   */
  it("survives its author's account, with the author cleared", async () => {
    const owner = await createUser("owner@example.test");
    const editor = await createUser("editor@example.test");
    const saved = await saveDesign({ userId: owner.id, design: seed() });
    if (isSaveFailure(saved)) throw new Error("expected the fixture design to save");

    const run = runOf(saved.record.design, 2);
    await appendHistory(prisma, saved.record.id, editor.id, run.entries, run.before);

    await prisma.user.delete({ where: { id: editor.id } });

    const rows = await prisma.designHistoryEntry.findMany({ where: { designId: saved.record.id } });
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.authorId === null)).toBe(true);
  });
});

/**
 * The claim the whole phase rests on: the `design` column and the log are
 * written together, so a revert computed from the log lands on a design that
 * matches what the column says.
 */
describe("saveDesign, writing both", () => {
  const editOf = (design: Design, replicas: number): NewHistoryEntry => ({
    command: scaleTo(design.nodes[0]?.id ?? "", replicas),
    label: `scaled to ${replicas.toString()}`,
  });

  const savedFixture = async () => {
    const user = await createUser(`both-${uniqueSuffix()}@example.test`);
    const saved = await saveDesign({ userId: user.id, design: seed() });
    if (isSaveFailure(saved)) throw new Error("expected the fixture design to save");
    return { userId: user.id, saved };
  };

  it("lands the design and its entries together", async () => {
    const { userId, saved } = await savedFixture();
    const edit = editOf(saved.record.design, 4);

    const result = await saveDesign({
      userId,
      id: saved.record.id,
      design: applyCommands(saved.record.design, [edit.command]).design,
      history: [edit],
      expectedTip: 0,
    });

    expect(isSaveFailure(result)).toBe(false);
    const rows = await prisma.designHistoryEntry.findMany({ where: { designId: saved.record.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.logPosition).toBe(1);
    expect(rows[0]?.authorId).toBe(userId);
  });

  /**
   * Replaying the log has to produce the stored design, or a revert built from
   * inverses lands somewhere nobody asked for. This is that property, end to
   * end through the real write path rather than through `appendHistory` alone.
   */
  it("leaves a log that replays to the stored design", async () => {
    const { userId, saved } = await savedFixture();

    const first = editOf(saved.record.design, 4);
    const afterFirst = applyCommands(saved.record.design, [first.command]).design;
    await saveDesign({
      userId,
      id: saved.record.id,
      design: afterFirst,
      history: [first],
      expectedTip: 0,
    });

    const second = editOf(afterFirst, 9);
    const afterSecond = applyCommands(afterFirst, [second.command]).design;
    const result = await saveDesign({
      userId,
      id: saved.record.id,
      design: afterSecond,
      history: [second],
      expectedTip: 1,
    });
    if (isSaveFailure(result)) throw new Error(`expected a save, got "${result}"`);

    expect(await designAtPosition(saved.record.id, 2)).toEqual(result.record.design);
  });

  /**
   * The check that keeps the property above true when two people are editing.
   * Without it the second writer's commands — computed against a design that
   * has since moved — get appended anyway, and the log stops replaying to the
   * stored design. Refusing is not a merge; it is declining to write a record
   * that would be wrong.
   */
  it("refuses a save whose log tip has moved underneath it", async () => {
    const { userId, saved } = await savedFixture();

    const mine = editOf(saved.record.design, 4);
    await saveDesign({
      userId,
      id: saved.record.id,
      design: applyCommands(saved.record.design, [mine.command]).design,
      history: [mine],
      expectedTip: 0,
    });

    // A second editor who loaded before that save, and so still believes the
    // log is empty.
    const theirs = editOf(saved.record.design, 7);
    const result = await saveDesign({
      userId,
      id: saved.record.id,
      design: applyCommands(saved.record.design, [theirs.command]).design,
      history: [theirs],
      expectedTip: 0,
    });

    expect(result).toBe("stale");
    // Refused whole, not half: neither the entry nor the design went in.
    expect(await prisma.designHistoryEntry.count({ where: { designId: saved.record.id } })).toBe(1);
    const stored = await prisma.design.findUniqueOrThrow({ where: { id: saved.record.id } });
    expect(Design.parse(stored.design).nodes[0]?.replicas).toBe(4);
  });

  /**
   * A save with nothing to log has no ordering to get wrong, so it keeps Phase
   * 14's last-writer-wins rather than acquiring a new way to fail.
   */
  it("does not check the tip when there is nothing to append", async () => {
    const { userId, saved } = await savedFixture();
    const edit = editOf(saved.record.design, 4);
    await saveDesign({
      userId,
      id: saved.record.id,
      design: applyCommands(saved.record.design, [edit.command]).design,
      history: [edit],
      expectedTip: 0,
    });

    const result = await saveDesign({
      userId,
      id: saved.record.id,
      design: { ...saved.record.design, title: "Renamed" },
    });

    expect(isSaveFailure(result)).toBe(false);
  });
});

describe("designAtPosition", () => {
  it("reconstructs the design as created at position 0", async () => {
    const { designId, created } = await designWithLog(5);

    expect(await designAtPosition(designId, 0)).toEqual(created);
  });

  it("reconstructs any point in the log", async () => {
    const { designId, nodeId } = await designWithLog(5);

    const at = async (position: number) =>
      (await designAtPosition(designId, position)).nodes.find((node) => node.id === nodeId)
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
      (await designAtPosition(designId, position)).nodes.find((node) => node.id === nodeId)
        ?.replicas;

    expect(await at(49)).toBe(49);
    expect(await at(50)).toBe(50);
    expect(await at(51)).toBe(51);
  });
});

describe("historyWindow", () => {
  it("hands back the whole log when it is shorter than the window", async () => {
    const { designId, created } = await designWithLog(5);

    const window = await historyWindow(designId, true);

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

    const window = await historyWindow(designId, true, 10);

    expect(window?.total).toBe(60);
    expect(window?.entries).toHaveLength(10);
    expect(window?.entries[0]?.logPosition).toBe(51);
    // `base` is the design before entry 51, which is entry 50's result.
    expect(window?.base.nodes.find((node) => node.id === nodeId)?.replicas).toBe(50);
  });

  it("is null for a design nobody has edited", async () => {
    const user = await createUser("unedited@example.test");
    const saved = await saveDesign({ userId: user.id, design: seed() });
    if (isSaveFailure(saved)) throw new Error("expected the fixture design to save");

    expect(await historyWindow(saved.record.id, true)).toBeNull();
  });
});

/**
 * A revert is the inverse of everything since the target, as one ordinary
 * command. The property worth pinning is not that the batch has the right
 * shape — `command-inverses.test.ts` covers batch inversion — but that applying
 * it to the CURRENT design lands exactly on the design at the target, through
 * the real log.
 */
describe("revertCommand over a real log", () => {
  const revertTo = async (designId: string, current: Design, target: number) => {
    const since = await commandsSince(designId, target);
    const command = revertCommand(await designAtPosition(designId, target), since, "reverted");
    if (command === null) throw new Error("expected a revert command");
    return applyCommands(current, [command]).design;
  };

  it("lands on the design at the target", async () => {
    const { designId, final, created } = await designWithLog(5);

    expect(await revertTo(designId, final, 2)).toEqual(await designAtPosition(designId, 2));
    expect(await revertTo(designId, final, 0)).toEqual(created);
  });

  it("reaches back past a snapshot", async () => {
    const { designId, final, nodeId } = await designWithLog(60);

    const reverted = await revertTo(designId, final, 20);

    expect(reverted.nodes.find((node) => node.id === nodeId)?.replicas).toBe(20);
  });

  /**
   * The claim that makes revert safe to offer: it is a command like any other,
   * so undoing a revert is just reverting again, and nothing is deleted.
   */
  it("is itself revertible", async () => {
    const { designId, userId, final } = await designWithLog(4);

    const since = await commandsSince(designId, 2);
    const command = revertCommand(await designAtPosition(designId, 2), since, "reverted to 2");
    if (command === null) throw new Error("expected a revert command");

    // The revert lands in the log the way a dispatch would.
    const afterRevert = applyCommands(final, [command]).design;
    await appendHistory(prisma, designId, userId, [{ command, label: "reverted to 2" }], [final]);

    // And reverting to the entry just before it puts everything back.
    expect(await revertTo(designId, afterRevert, 4)).toEqual(final);
  });

  it("declines when the design is already at the target", async () => {
    const { designId, final } = await designWithLog(3);

    expect(revertCommand(final, await commandsSince(designId, 3), "reverted")).toBeNull();
  });
});

/**
 * The gate, where it can actually be tested. `auth.ts` is stubbed in this
 * project's tests, so a rule that lives only in a Server Action is a rule
 * nothing can prove — which is why this one sits in the storage layer beside
 * `deleteDesign`'s identical owner-only check rather than in `actions.ts`.
 */
describe("revertPlan", () => {
  const shared = async () => {
    const owner = await createUser(`owner-${uniqueSuffix()}@example.test`);
    const editor = await createUser(`editor-${uniqueSuffix()}@example.test`);
    const stranger = await createUser(`stranger-${uniqueSuffix()}@example.test`);

    const saved = await saveDesign({ userId: owner.id, design: seed() });
    if (isSaveFailure(saved)) throw new Error("expected the fixture design to save");

    const run = runOf(saved.record.design, 3);
    await appendHistory(prisma, saved.record.id, owner.id, run.entries, run.before);
    await prisma.designCollaborator.create({
      data: { designId: saved.record.id, userId: editor.id, role: "editor" },
    });

    return { owner, editor, stranger, designId: saved.record.id, ...run };
  };

  it("gives the owner a command that lands on the target", async () => {
    const { owner, designId, final } = await shared();

    const plan = await revertPlan(owner.id, designId, 1);
    if (isRevertRefusal(plan)) throw new Error(`expected a plan, got "${plan}"`);

    expect(plan.label).toBe("reverted to scaled to 1");
    expect(applyCommands(final, [plan.command]).design).toEqual(
      await designAtPosition(designId, 1),
    );
  });

  /**
   * The Done-when criterion, and the reason revert is not gated by
   * `writableBy`: an editor can change any field of this design, and still
   * cannot roll the whole thing back over everyone else's work.
   */
  it("refuses an editor, who can otherwise write to this design", async () => {
    const { editor, designId } = await shared();

    expect(await revertPlan(editor.id, designId, 1)).toBe("not-owner");
  });

  it("refuses a stranger", async () => {
    const { stranger, designId } = await shared();

    expect(await revertPlan(stranger.id, designId, 1)).toBe("not-owner");
  });

  it("names the design as created when reverting all the way back", async () => {
    const { owner, designId } = await shared();

    const plan = await revertPlan(owner.id, designId, 0);
    if (isRevertRefusal(plan)) throw new Error(`expected a plan, got "${plan}"`);

    expect(plan.label).toBe("reverted to the design as created");
  });

  it("refuses a revert to where the design already is", async () => {
    const { owner, designId } = await shared();

    expect(await revertPlan(owner.id, designId, 3)).toBe("already-there");
  });
});

describe("listHistory", () => {
  it("pages backwards from the tip", async () => {
    const { designId } = await designWithLog(10);

    const newest = await listHistory(designId, true, { take: 4 });
    expect(newest.map((entry) => entry.logPosition)).toEqual([10, 9, 8, 7]);

    const older = await listHistory(designId, true, { take: 4, before: 7 });
    expect(older.map((entry) => entry.logPosition)).toEqual([6, 5, 4, 3]);
  });

  it("names the author for a reader entitled to it", async () => {
    const { designId } = await designWithLog(2);

    const entries = await listHistory(designId, true);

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

    const entries = await listHistory(designId, false);

    expect(entries).toHaveLength(2);
    expect(entries.every((entry) => entry.author === null)).toBe(true);
  });
});
