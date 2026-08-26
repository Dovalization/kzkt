import "server-only";

// `Prisma` is both a namespace of types and a runtime value — `Prisma.JsonNull`
// is the sentinel that distinguishes a JSON `null` from an absent column.
import { type CollaboratorRole, type DesignVisibility, Prisma } from "@prisma/client";
import { applyCommands } from "kzkt/design/commands";
import { Design } from "kzkt/design/design";
import { WorkloadInput } from "kzkt/simulation/workload";
import { z } from "zod";

import { getPrisma } from "@/shared/infra/prisma";
import { appendHistory, type NewHistoryEntry, type PersistedRow } from "@/storage/design/history";

export interface DesignSnapshot {
  id: string;
  title: string;
  updatedAt: Date;
  /**
   * How many nodes the design holds — a size, so a row says what it is as well
   * as what it is called, and a delete confirmation can state what is lost.
   */
  nodeCount: number;
}

export interface DesignRecord extends DesignSnapshot {
  design: Design;
  workload: WorkloadInput | null;
}

export interface SaveDesignInput {
  userId: string;
  /** Absent creates; present updates, and only if the row is already theirs. */
  id?: string;
  design: Design;
  workload?: WorkloadInput | null;
  /**
   * The history entries this save is also responsible for, oldest first
   * (`docs/MILESTONE-16.md`). Omitted by every caller that has no log to keep —
   * a scenario's scratch row, an import, a test.
   */
  history?: NewHistoryEntry[];
  /**
   * What the caller believes the log's tip is. A mismatch means someone else
   * wrote in between, and the whole save is refused rather than interleaved:
   * appending commands computed against a design that has since moved gives a
   * log whose replay does not produce the stored design, and a revert computed
   * from it lands somewhere nobody asked for.
   *
   * Only checked when `history` is non-empty. A save with nothing to log has
   * no ordering to get wrong, and last-writer-wins on the `design` column is
   * the behaviour that shipped in Phase 14.
   */
  expectedTip?: number;
}

/** Why a save did not happen, for a caller that has to tell a person. */
export type SaveDesignFailure = "not-found" | "stale";

/**
 * A save that happened: the row as it now stands, and what the log assigned.
 * `persisted` is what the writer relays so everybody else can file the commands
 * they already applied at the positions Postgres chose — empty when no history
 * was sent.
 */
export interface SaveDesignResult {
  record: DesignRecord;
  persisted: PersistedRow[];
}

/** Narrows `saveDesign`'s result. What the check asks is "did this save happen". */
export const isSaveFailure = (
  result: SaveDesignResult | SaveDesignFailure,
): result is SaveDesignFailure => typeof result === "string";

/**
 * Nothing about the `Json` column guarantees it still matches the schema — a
 * migration, a manual edit or an older writer could each have left something
 * else there — so it is parsed on the way out rather than cast.
 */
const parseRow = (row: {
  id: string;
  title: string;
  updatedAt: Date;
  design: Prisma.JsonValue;
  workload: Prisma.JsonValue | null;
}): DesignRecord => {
  const design = Design.parse(row.design);

  return {
    id: row.id,
    title: row.title,
    updatedAt: row.updatedAt,
    // Read off the parsed document rather than asked of the database, unlike
    // `listDesigns` — here the whole design has already been fetched and
    // validated, so a second opinion could only ever disagree with it.
    nodeCount: design.nodes.length,
    design,
    workload: row.workload === null ? null : WorkloadInput.parse(row.workload),
  };
};

/**
 * Prisma's `InputJsonValue` does not accept an arbitrary typed object, and the
 * usual workaround — `as unknown as Prisma.InputJsonValue` — asserts precisely
 * the thing nobody has checked. A round trip checks it instead: anything not
 * JSON-representable does not survive to reach the column unnoticed.
 */
const toJsonValue = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

/**
 * The design before each of these commands, given the design before the first.
 * Only the snapshot rows use them, but computing the whole run keeps
 * `appendHistory` from having to know which positions will need one.
 */
const designsBefore = (start: Design, entries: NewHistoryEntry[]): Design[] =>
  entries.reduce<Design[]>(
    (states, entry) => {
      const before = states[states.length - 1] ?? start;
      return [...states, applyCommands(before, [entry.command]).design];
    },
    [start],
  );

/**
 * The write-access condition every mutation past creation shares: the owner, an
 * editor-role collaborator, or a public link whose ceiling is `"editor"`.
 */
const writableBy = (userId: string): Prisma.DesignWhereInput => ({
  OR: [
    { userId },
    { collaborators: { some: { userId, role: "editor" } } },
    { visibility: "public", publicRole: "editor" },
  ],
});

/**
 * `scenarioId: null` excludes scenario continuity rows: scratch state for a
 * scenario nobody chose to save under a name is not a design to list.
 */
/**
 * A row as Postgres hands it back, before it is trusted.
 *
 * `nodeCount` is nullable at the database's word rather than at the schema's:
 * `jsonb_array_length` returns NULL for a row whose `design` has no `nodes`
 * key, which no design written by this app has. Coercing to zero rather than
 * throwing is the right failure for a decoration — a list should still render
 * if one row is odd, and the count is not what anybody opened the page for.
 */
const DesignSummaryRow = z.object({
  id: z.string(),
  title: z.string(),
  updatedAt: z.date(),
  nodeCount: z.number().int().nullable(),
});

/**
 * The only raw query in this file, and the reason is the JSON column.
 *
 * Counting nodes through Prisma means selecting `design` — the whole document,
 * for every row — and reading `.length` off it in JS, which transfers a
 * megabyte of graph to render a list of titles. `jsonb_array_length` answers
 * it in the database and sends back an integer.
 *
 * Interpolations are tagged-template parameters, not string concatenation, so
 * the ownership filter is a bound value like any Prisma `where`. The result is
 * parsed rather than asserted, because a raw query returns whatever the
 * database says and nothing above has checked it — the same rule the rest of
 * this file follows with `Design.parse`.
 */
export async function listDesigns(userId: string): Promise<DesignSnapshot[]> {
  const rows = await getPrisma().$queryRaw`
    SELECT
      id,
      title,
      updated_at AS "updatedAt",
      jsonb_array_length(design -> 'nodes') AS "nodeCount"
    FROM designs
    WHERE user_id = ${userId} AND scenario_id IS NULL
    ORDER BY updated_at DESC
  `;

  return DesignSummaryRow.array()
    .parse(rows)
    .map((row) => ({ ...row, nodeCount: row.nodeCount ?? 0 }));
}

/**
 * Readable by the owner, a collaborator of any role, or anyone once
 * `visibility` is `"public"`. That last branch does not check `publicRole`,
 * because a viewer-capped link still has to read the design to view it;
 * `publicRole` gates the write path only.
 */
export async function getDesign(userId: string, id: string): Promise<DesignRecord | null> {
  const row = await getPrisma().design.findFirst({
    where: {
      id,
      OR: [{ userId }, { collaborators: { some: { userId } } }, { visibility: "public" }],
    },
  });
  return row === null ? null : parseRow(row);
}

/**
 * `"not-found"` for a row that is not the caller's — indistinguishable, on
 * purpose, from one that does not exist — and `"stale"` for a log that moved
 * under them.
 *
 * **The design and its history are written in one transaction**, which is what
 * makes a revert computed from the log sound: a log ahead of or behind the
 * `design` column produces inverses that do not compose back to the design
 * anybody is looking at.
 */
export async function saveDesign(
  input: SaveDesignInput,
): Promise<SaveDesignResult | SaveDesignFailure> {
  // Re-parsed even though the type says `Design`: a client is not a trust
  // boundary.
  const design = Design.parse(input.design);
  const workload = input.workload == null ? null : WorkloadInput.parse(input.workload);
  const history = input.history ?? [];

  const record = {
    // Denormalised from the design rather than passed separately, so the column
    // and the document cannot disagree.
    title: design.title,
    design: toJsonValue(design),
    workload: workload === null ? Prisma.JsonNull : toJsonValue(workload),
  };

  if (input.id === undefined) {
    const created = await getPrisma().design.create({
      data: { ...record, userId: input.userId },
    });
    return { record: parseRow(created), persisted: [] };
  }

  const id = input.id;

  if (history.length === 0) {
    // A viewer-capped public link matches none of `writableBy`'s three
    // branches and updates zero rows, same as a stranger would.
    const { count } = await getPrisma().design.updateMany({
      where: { id, ...writableBy(input.userId) },
      data: record,
    });
    if (count === 0) return "not-found";

    const saved = await getDesign(input.userId, id);
    return saved === null ? "not-found" : { record: saved, persisted: [] };
  }

  const outcome = await getPrisma().$transaction(async (tx) => {
    // The DESIGN as well as the tip: the stored design is the state the
    // caller's first pending command was applied to, which is what
    // `appendHistory` needs for its snapshot rows.
    const existing = await tx.design.findFirst({
      where: { id, ...writableBy(input.userId) },
      select: { design: true },
    });
    if (existing === null) return "not-found" as const;

    const tip = await tx.designHistoryEntry.findFirst({
      where: { designId: id },
      orderBy: { logPosition: "desc" },
      select: { logPosition: true },
    });
    if (input.expectedTip !== undefined && input.expectedTip !== (tip?.logPosition ?? 0)) {
      return "stale" as const;
    }

    await tx.design.update({ where: { id }, data: record });
    const persisted = await appendHistory(
      tx,
      id,
      input.userId,
      history,
      designsBefore(Design.parse(existing.design), history),
    );

    return { persisted };
  });

  if (outcome === "not-found" || outcome === "stale") return outcome;

  const saved = await getDesign(input.userId, id);
  return saved === null ? "not-found" : { record: saved, persisted: outcome.persisted };
}

/**
 * The traffic model alone, leaving the document it is pinned to untouched.
 *
 * Narrow on purpose: a workload change has no command behind it, so routing it
 * through `saveDesign` would write the whole record — and in a room the
 * `design` column may already carry a peer's previewed command, which would go
 * durable with no log entry behind it.
 */
export async function saveWorkload(
  userId: string,
  id: string,
  workload: WorkloadInput,
): Promise<boolean> {
  const { count } = await getPrisma().design.updateMany({
    where: { id, ...writableBy(userId) },
    data: { workload: toJsonValue(workload) },
  });
  return count > 0;
}

/**
 * Owner-only, deliberately narrower than `saveDesign`: an invited or public
 * editor can change a design's content but not remove the row.
 */
export async function deleteDesign(userId: string, id: string): Promise<boolean> {
  const { count } = await getPrisma().design.deleteMany({ where: { id, userId } });
  return count > 0;
}

export interface DesignAccessCollaborator {
  userId: string;
  role: CollaboratorRole;
  name: string | null;
  email: string | null;
  image: string | null;
}

export interface DesignAccessOwner {
  userId: string;
  name: string | null;
  email: string | null;
  image: string | null;
}

export interface DesignAccess {
  userId: string;
  title: string;
  visibility: DesignVisibility;
  publicRole: CollaboratorRole | null;
  owner: DesignAccessOwner;
  collaborators: DesignAccessCollaborator[];
}

/**
 * The raw ingredients `designRoleFor` needs — deliberately not scoped to a
 * caller, unlike every other query here. Safe because every Server Action that
 * calls this turns a `null` role into the same `notFound()` a missing row gets,
 * so "exists but you have no role" never becomes observable.
 */
export async function getDesignAccess(id: string): Promise<DesignAccess | null> {
  const row = await getPrisma().design.findUnique({
    where: { id },
    select: {
      userId: true,
      title: true,
      visibility: true,
      publicRole: true,
      user: { select: { name: true, email: true, image: true } },
      collaborators: {
        select: {
          userId: true,
          role: true,
          user: { select: { name: true, email: true, image: true } },
        },
      },
    },
  });
  if (row === null) return null;

  const { user, ...design } = row;

  return {
    ...design,
    // Flattened out of Prisma's nesting so a caller never has to know a
    // `Design`, a `DesignCollaborator` and a `User` are three tables.
    owner: { userId: row.userId, name: user.name, email: user.email, image: user.image },
    collaborators: row.collaborators.map((collaborator) => ({
      userId: collaborator.userId,
      role: collaborator.role,
      name: collaborator.user.name,
      email: collaborator.user.email,
      image: collaborator.user.image,
    })),
  };
}

/** Re-checks `writableBy` rather than trusting the Server Action's own gate. */
export async function setVisibility(
  callerId: string,
  id: string,
  visibility: DesignVisibility,
  publicRole: CollaboratorRole | null,
): Promise<boolean> {
  const { count } = await getPrisma().design.updateMany({
    where: { id, ...writableBy(callerId) },
    data: { visibility, publicRole },
  });
  return count > 0;
}

/**
 * Invites or re-invites, upserting on `[designId, userId]`.
 *
 * A find-then-write rather than this file's usual one atomic statement:
 * permission is on the *design* row and the write is on the *collaborator* row,
 * and `upsert`'s where clause has to be unique, so the two cannot be combined.
 * The window is a design's sharing settings changing between two calls a
 * fraction of a second apart.
 */
export async function addCollaborator(
  callerId: string,
  designId: string,
  collaboratorUserId: string,
  role: CollaboratorRole,
): Promise<boolean> {
  const design = await getPrisma().design.findFirst({
    where: { id: designId, ...writableBy(callerId) },
    select: { id: true },
  });
  if (design === null) return false;

  await getPrisma().designCollaborator.upsert({
    where: { designId_userId: { designId, userId: collaboratorUserId } },
    create: { designId, userId: collaboratorUserId, role },
    update: { role },
  });
  return true;
}

/** Same find-then-write shape as `addCollaborator`, for the same reason. */
export async function removeCollaborator(
  callerId: string,
  designId: string,
  collaboratorUserId: string,
): Promise<boolean> {
  const design = await getPrisma().design.findFirst({
    where: { id: designId, ...writableBy(callerId) },
    select: { id: true },
  });
  if (design === null) return false;

  await getPrisma().designCollaborator.deleteMany({
    where: { designId, userId: collaboratorUserId },
  });
  return true;
}

export interface SaveScenarioDesignInput {
  userId: string;
  scenarioId: string;
  design: Design;
  workload?: WorkloadInput | null;
}

/**
 * The design a visitor is mid-attempt on for one scenario — the `Design` row
 * `@@unique([userId, scenarioId])` guarantees is unique, not a new shape.
 */
export async function getScenarioDesign(
  userId: string,
  scenarioId: string,
): Promise<DesignRecord | null> {
  const row = await getPrisma().design.findUnique({
    where: { userId_scenarioId: { userId, scenarioId } },
  });
  return row === null ? null : parseRow(row);
}

/**
 * Upsert rather than `saveDesign`'s create/update split: there is no id to
 * pass, so the caller never knows whether this scenario already has a row, and
 * the unique constraint is what keeps that from being a read-then-write race.
 */
export async function saveScenarioDesign(input: SaveScenarioDesignInput): Promise<DesignRecord> {
  const design = Design.parse(input.design);
  const workload = input.workload == null ? null : WorkloadInput.parse(input.workload);

  const record = {
    title: design.title,
    design: toJsonValue(design),
    workload: workload === null ? Prisma.JsonNull : toJsonValue(workload),
  };

  const saved = await getPrisma().design.upsert({
    where: { userId_scenarioId: { userId: input.userId, scenarioId: input.scenarioId } },
    create: { ...record, userId: input.userId, scenarioId: input.scenarioId },
    update: record,
  });

  return parseRow(saved);
}
