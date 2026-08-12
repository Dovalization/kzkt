import "server-only";

import { Prisma } from "@prisma/client";

import { applyCommands } from "@/design/commands";
import { Design } from "@/design/design";
import { Command } from "@/design/history";
import { revertCommand } from "@/design/revert";
import { getPrisma } from "@/shared/infra/prisma";

import type { PrismaClient } from "@prisma/client";

/**
 * A design's history, persisted (`docs/MILESTONE-16.md`).
 *
 * The store already keeps this log in memory (`src/design/store.ts`); this is
 * where it survives a reload, gains an author, and becomes readable by anyone
 * with access to the design. The `design` column stays authoritative for
 * loading — nothing here is replayed to answer "what does this design look like
 * now" — but the two are written in one transaction, so they cannot disagree.
 * That is what makes a revert computed from this log sound.
 *
 * **`snapshot` here means the design BEFORE its own entry's command, which is
 * the opposite of the store's convention.** Not an oversight, and the reason is
 * specific: a persisted log has to be able to express *the design as created*,
 * and an after-the-entry snapshot cannot — there is no entry zero to hang one
 * on. Writing one on position 1 under this convention gives it for free. The
 * two never meet: a client is handed a resolved `Design` by `historyWindow`
 * below and never sees a persisted snapshot at all, so the boundary where the
 * conventions differ is this file.
 */

/**
 * How often a snapshot is written, matching the store's interval by coincidence
 * rather than by sharing a constant — they answer to different conventions, and
 * a shared number would imply the two are the same mechanism.
 */
const SNAPSHOT_INTERVAL = 50;

/**
 * How much of the log a client is seeded with. The rest is paged by the panel.
 *
 * Sized against the page payload, which is what a window actually saves: a
 * seeded entry is ~146 bytes serialised, so this is 29 KB against 1.4 MB for a
 * ten-thousand-entry log. The edit loop is not the reason — dispatch copies
 * pointers and stays under 0.007 ms even at five thousand entries.
 */
export const WINDOW_SIZE = 200;

export interface HistoryAuthor {
  userId: string;
  name: string | null;
  /**
   * The fallback when an account has no name, which is every magic-link
   * sign-in. Shown to the same audience `SharePanel` already shows emails to —
   * `withAuthors` is false below `editor`, so this whole object is absent
   * rather than an email being served to a viewer.
   */
  email: string | null;
  image: string | null;
}

export interface HistoryEntryRecord {
  logPosition: number;
  createdAt: Date;
  command: Command;
  label: string;
  undoesLogPosition: number | null;
  /**
   * `null` for two different reasons that are deliberately not distinguished:
   * the reader is below `editor` and does not get authorship at all, or the
   * author's account is gone (`authorId` is `SetNull`). A caller that needs to
   * tell those apart is asking a question this phase decided not to answer.
   */
  author: HistoryAuthor | null;
}

/** What the store is seeded with on load — a window, not the whole log. */
export interface HistoryWindow {
  /** The design as it stood before `entries[0]`. The store's `base`. */
  base: Design;
  entries: HistoryEntryRecord[];
  /** Every entry in the log, so a panel knows there is more than it was given. */
  total: number;
}

interface HistoryRow {
  logPosition: number;
  createdAt: Date;
  command: Prisma.JsonValue;
  label: string;
  undoesLogPosition: number | null;
  author: { id: string; name: string | null; email: string | null; image: string | null } | null;
}

/**
 * The `command` column is `Json`, which is honest — nothing about the database
 * guarantees it still matches the schema after a migration or a hand edit. So
 * it is parsed on the way out rather than cast, the same discipline
 * `designs.ts` applies to `design`.
 */
const parseHistoryRow = (row: HistoryRow, withAuthor: boolean): HistoryEntryRecord => ({
  logPosition: row.logPosition,
  createdAt: row.createdAt,
  command: Command.parse(row.command),
  label: row.label,
  undoesLogPosition: row.undoesLogPosition,
  author:
    withAuthor && row.author !== null
      ? {
          userId: row.author.id,
          name: row.author.name,
          email: row.author.email,
          image: row.author.image,
        }
      : null,
});

/**
 * Author identity is dropped in the SELECT rather than in the mapper when the
 * reader is not entitled to it, so a viewer's payload never contains a name to
 * leak. `docs/MILESTONE-16.md` step 0 — making a design public must not publish
 * the list of everyone who edited it.
 */
const authorSelect = (withAuthors: boolean) =>
  withAuthors ? { select: { id: true, name: true, email: true, image: true } } : false;

const historySelect = (withAuthors: boolean) => ({
  logPosition: true as const,
  createdAt: true as const,
  command: true as const,
  label: true as const,
  undoesLogPosition: true as const,
  author: authorSelect(withAuthors),
});

/**
 * The design as it stood after the entry at `logPosition`; `0` is the design as
 * created.
 *
 * Replays from the nearest snapshot at or before the target, which is the whole
 * reason snapshots exist — bounded by `SNAPSHOT_INTERVAL` rather than by the age
 * of the document. Under this file's before-the-entry convention the snapshot's
 * own command is part of the replay, unlike the store's.
 *
 * Throws if the log has no snapshot at or before the target, which means a row
 * was written without one where the interval required it. Loud rather than
 * silently replaying from the wrong start.
 */
export async function designAtPosition(designId: string, logPosition: number): Promise<Design> {
  const anchor = await getPrisma().designHistoryEntry.findFirst({
    // `DbNull` rather than `null`: on a nullable `Json` column Prisma needs to
    // know whether you mean an absent column or a JSON `null` stored in it.
    where: {
      designId,
      logPosition: { lte: Math.max(logPosition, 1) },
      snapshot: { not: Prisma.DbNull },
    },
    orderBy: { logPosition: "desc" },
    select: { logPosition: true, snapshot: true },
  });

  if (anchor === null || anchor.snapshot === null) {
    throw new Error(`design ${designId} has no snapshot at or before position ${logPosition}`);
  }

  const start = Design.parse(anchor.snapshot);
  if (logPosition < anchor.logPosition) return start;

  const since = await getPrisma().designHistoryEntry.findMany({
    where: { designId, logPosition: { gte: anchor.logPosition, lte: logPosition } },
    orderBy: { logPosition: "asc" },
    select: { command: true },
  });

  return applyCommands(
    start,
    since.map((row) => Command.parse(row.command)),
  ).design;
}

/**
 * The tail of the log plus the design it starts from, for seeding a client.
 *
 * A window rather than the whole log to bound what every page load carries —
 * see `WINDOW_SIZE`. The panel pages the rest.
 *
 * The client is handed a resolved `base`, never a snapshot: that is what keeps
 * this file's snapshot convention from escaping it.
 */
export async function historyWindow(
  designId: string,
  withAuthors: boolean,
  size: number = WINDOW_SIZE,
): Promise<HistoryWindow | null> {
  const total = await getPrisma().designHistoryEntry.count({ where: { designId } });
  if (total === 0) return null;

  const tip = await getPrisma().designHistoryEntry.findFirst({
    where: { designId },
    orderBy: { logPosition: "desc" },
    select: { logPosition: true },
  });
  if (tip === null) return null;

  const from = Math.max(1, tip.logPosition - size + 1);
  const rows = await getPrisma().designHistoryEntry.findMany({
    where: { designId, logPosition: { gte: from } },
    orderBy: { logPosition: "asc" },
    select: historySelect(withAuthors),
  });

  return {
    base: await designAtPosition(designId, from - 1),
    entries: rows.map((row) => parseHistoryRow(row, withAuthors)),
    total,
  };
}

export interface ListHistoryOptions {
  /** Newest first, so a panel pages backwards from the tip. */
  before?: number;
  take?: number;
}

/** A page of the log, newest first — what the history panel reads. */
export async function listHistory(
  designId: string,
  withAuthors: boolean,
  options: ListHistoryOptions = {},
): Promise<HistoryEntryRecord[]> {
  const rows = await getPrisma().designHistoryEntry.findMany({
    where: {
      designId,
      ...(options.before === undefined ? {} : { logPosition: { lt: options.before } }),
    },
    orderBy: { logPosition: "desc" },
    take: options.take ?? 50,
    select: historySelect(withAuthors),
  });

  return rows.map((row) => parseHistoryRow(row, withAuthors));
}

/**
 * Everything after `afterPosition`, oldest first — what a revert has to undo.
 *
 * Unbounded on purpose, unlike every other read here: a revert to the very
 * first entry of a long log genuinely needs all of it, and a page would either
 * silently revert part of the way or need the caller to loop. The size is
 * bounded by how far back someone reverts, which is a deliberate act, not by
 * how long they have been editing.
 */
export async function commandsSince(designId: string, afterPosition: number): Promise<Command[]> {
  const rows = await getPrisma().designHistoryEntry.findMany({
    where: { designId, logPosition: { gt: afterPosition } },
    orderBy: { logPosition: "asc" },
    select: { command: true },
  });

  return rows.map((row) => Command.parse(row.command));
}

/**
 * The tip of a design's log, or `0` for one nobody has edited.
 *
 * Read by the realtime room, which has to seed its own counter from wherever
 * Postgres left off — two allocators handing out the same `logPosition` is what
 * `@@unique([designId, logPosition])` would otherwise catch, loudly and late.
 */
export async function latestLogPosition(designId: string): Promise<number> {
  const tip = await getPrisma().designHistoryEntry.findFirst({
    where: { designId },
    orderBy: { logPosition: "desc" },
    select: { logPosition: true },
  });
  return tip?.logPosition ?? 0;
}

/** The label on one entry, for naming what a revert went back to. */
export async function labelAt(designId: string, logPosition: number): Promise<string | null> {
  const row = await getPrisma().designHistoryEntry.findUnique({
    where: { designId_logPosition: { designId, logPosition } },
    select: { label: true },
  });
  return row?.label ?? null;
}

export interface RevertPlan {
  command: Command;
  label: string;
}

/** Why a revert was refused, for a caller that has to tell a person. */
export type RevertRefusal = "not-owner" | "already-there";

export const isRevertRefusal = (plan: RevertPlan | RevertRefusal): plan is RevertRefusal =>
  typeof plan === "string";

/**
 * The command that takes a design back to `toLogPosition`, for the caller to
 * dispatch. `0` is the design as created.
 *
 * **Owner-only, and checked here rather than in the Server Action.** Every
 * other authorization rule in this layer is a `where` clause — `deleteDesign`
 * is owner-only the same way — and putting this one beside them is what makes
 * it testable at all: `auth.ts` is stubbed in tests, so a gate that lives only
 * in an action is a gate nothing can prove. Narrower than `writableBy` on the
 * reasoning Phase 14 recorded for delete: an editor changing a field is
 * recoverable, rolling the whole document back over other people's work is a
 * different kind of act.
 *
 * Reads nothing it does not need and writes nothing at all. The revert is an
 * ordinary command, so the caller's normal save path is what records it — which
 * is what keeps revert off a second write path.
 */
export async function revertPlan(
  callerId: string,
  designId: string,
  toLogPosition: number,
): Promise<RevertPlan | RevertRefusal> {
  const owned = await getPrisma().design.findFirst({
    where: { id: designId, userId: callerId },
    select: { id: true },
  });
  if (owned === null) return "not-owner";

  const since = await commandsSince(designId, toLogPosition);
  const target =
    toLogPosition === 0
      ? "the design as created"
      : ((await labelAt(designId, toLogPosition)) ?? "an earlier point");

  const label = `reverted to ${target}`;
  const command = revertCommand(await designAtPosition(designId, toLogPosition), since, label);

  return command === null ? "already-there" : { command, label };
}

export interface NewHistoryEntry {
  command: Command;
  label: string;
  undoesLogPosition?: number | undefined;
}

/**
 * Prisma's `InputJsonValue` will not take an arbitrary typed object, and the
 * usual `as unknown as` asserts precisely what nobody checked. A round trip
 * through JSON checks it instead — same reasoning as `designs.ts`.
 */
const toJsonValue = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

/**
 * Append entries to a design's log, assigning positions and stamping the author.
 *
 * **Takes a transaction client**, because this must land with the design write
 * or not at all: a log that is ahead of or behind the `design` column produces a
 * revert that lands somewhere nobody asked for. `designs.ts`'s `saveDesign` is
 * the only caller.
 *
 * Positions are assigned here rather than trusted from the client. `designAfter`
 * is the design each entry produced, needed only for the snapshot rows — the
 * caller has them from the same replay it already did.
 */
/**
 * What a write assigned, for the caller to relay.
 *
 * `createdAt` is serialised here rather than handed on as a `Date`, because
 * everything downstream of this is either a Server Action boundary or a socket
 * payload, and both want a string.
 */
export interface PersistedRow {
  logPosition: number;
  createdAt: string;
}

export async function appendHistory(
  tx: Pick<PrismaClient, "designHistoryEntry">,
  designId: string,
  authorId: string,
  entries: NewHistoryEntry[],
  designBefore: Design[],
): Promise<PersistedRow[]> {
  if (entries.length === 0) return [];

  const tip = await tx.designHistoryEntry.findFirst({
    where: { designId },
    orderBy: { logPosition: "desc" },
    select: { logPosition: true },
  });
  const startAt = (tip?.logPosition ?? 0) + 1;

  // `createManyAndReturn` rather than `createMany`: the relay reports what
  // Postgres assigned, and `createdAt` is Postgres's to assign. Without the
  // returned rows the only timestamp available is the sender's own clock, which
  // would make a peer's live history panel disagree with the same panel after a
  // reload.
  const created = await tx.designHistoryEntry.createManyAndReturn({
    select: { logPosition: true, createdAt: true },
    data: entries.map((entry, index) => {
      const logPosition = startAt + index;
      const before = designBefore[index];
      // Position 1 always carries one, which is what makes "the design as
      // created" reachable at all — see this file's note on the convention.
      const isSnapshotPosition = logPosition === 1 || logPosition % SNAPSHOT_INTERVAL === 0;

      return {
        designId,
        logPosition,
        authorId,
        command: toJsonValue(entry.command),
        label: entry.label,
        undoesLogPosition: entry.undoesLogPosition ?? null,
        // `DbNull`, not `JsonNull` — "this row has no snapshot" is an absent
        // column, and `JsonNull` would store a JSON `null` IN the column, which
        // is a value. `designAtPosition`'s `{ not: DbNull }` would then match
        // every row and read the snapshot back as null on the one it picked.
        snapshot: isSnapshotPosition && before !== undefined ? toJsonValue(before) : Prisma.DbNull,
      };
    }),
  });

  return created.map((row) => ({
    logPosition: row.logPosition,
    createdAt: row.createdAt.toISOString(),
  }));
}
