import "server-only";

// `Prisma` is both a namespace of types and a runtime value — `Prisma.JsonNull`
// is the sentinel that distinguishes a JSON `null` from an absent column.
import { type CollaboratorRole, type DesignVisibility, Prisma } from "@prisma/client";

import { applyCommands } from "@/design/commands";
import { Design } from "@/design/design";
import { appendHistory, type NewHistoryEntry, type PersistedRow } from "@/design/storage/history";
import { getPrisma } from "@/shared/infra/prisma";
import { WorkloadSpec } from "@/simulation/workload";

/**
 * Design persistence.
 *
 * **Every function here takes `userId` and every query filters on it.** That is
 * the authorization boundary, and it is deliberately not optional or defaulted
 * — a caller cannot forget to pass it, because it will not compile.
 *
 * Note the use of `updateMany`/`deleteMany` for single rows. `update` and
 * `delete` require a *unique* where clause, so scoping them by owner is not
 * expressible: you would have to fetch by id, check ownership in application
 * code, then write. The `*Many` variants take a compound filter, which pushes
 * the ownership check into the same statement as the write. One round trip, and
 * no window between the check and the write.
 */

export interface DesignSummary {
  id: string;
  title: string;
  updatedAt: Date;
}

export interface DesignRecord extends DesignSummary {
  design: Design;
  workload: WorkloadSpec | null;
}

export interface SaveDesignInput {
  userId: string;
  /** Absent creates; present updates, and only if the row is already theirs. */
  id?: string;
  design: Design;
  workload?: WorkloadSpec | null;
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
 *
 * `persisted` is empty whenever no history was sent — a create, or a save that
 * only moved the workload. It is what the writer relays so everybody else can
 * file the commands they already applied at the positions Postgres chose.
 */
export interface SaveDesignResult {
  record: DesignRecord;
  persisted: PersistedRow[];
}

/**
 * Narrows `saveDesign`'s result. A named guard rather than `typeof` at each
 * call site: what the check is really asking is "did this save happen", and
 * the shape it happens to test is not the interesting part.
 */
export const isSaveFailure = (
  result: SaveDesignResult | SaveDesignFailure,
): result is SaveDesignFailure => typeof result === "string";

/**
 * The `design` column is `Json` — Prisma types it as `JsonValue`, which is
 * honest: nothing about the database guarantees it still matches the schema.
 * A migration, a manual edit, or an older writer could all have left something
 * else there, so it is parsed on the way out rather than cast.
 */
const parseRow = (row: {
  id: string;
  title: string;
  updatedAt: Date;
  design: Prisma.JsonValue;
  workload: Prisma.JsonValue | null;
}): DesignRecord => ({
  id: row.id,
  title: row.title,
  updatedAt: row.updatedAt,
  design: Design.parse(row.design),
  workload: row.workload === null ? null : WorkloadSpec.parse(row.workload),
});

/**
 * Prisma's `InputJsonValue` does not accept an arbitrary typed object, and the
 * usual workaround is `as unknown as Prisma.InputJsonValue` — an assertion that
 * asserts precisely the thing nobody has checked.
 *
 * A round trip through JSON checks it instead. These values come from Zod, so
 * they are already plain data, and this is what proves it: anything that is not
 * JSON-representable does not survive, so it cannot reach the column
 * unnoticed. The cost is one serialise per save, next to a query.
 */
const toJsonValue = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

/**
 * The design before each of these commands, given the design before the first.
 *
 * Only the snapshot rows actually use these, but computing the run is one
 * replay of a handful of commands and it keeps `appendHistory` from having to
 * know which positions will need one.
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
 * The write-access condition shared by every mutation past creation: the
 * owner, an editor-role collaborator, or a public link whose ceiling is
 * `"editor"`. Factored out once a fourth caller needed the identical `OR`
 * (`saveDesign`, `setVisibility`, `addCollaborator`, `removeCollaborator`).
 */
const writableBy = (userId: string): Prisma.DesignWhereInput => ({
  OR: [
    { userId },
    { collaborators: { some: { userId, role: "editor" } } },
    { visibility: "public", publicRole: "editor" },
  ],
});

/**
 * `scenarioId: null` excludes the rows Phase 9's scenario continuity writes —
 * those are scratch state for a scenario a user never chose to save under a
 * name, not something "Your designs" should list. See `getScenarioDesign`/
 * `saveScenarioDesign` below.
 */
export async function listDesigns(userId: string): Promise<DesignSummary[]> {
  return getPrisma().design.findMany({
    where: { userId, scenarioId: null },
    select: { id: true, title: true, updatedAt: true },
    orderBy: { updatedAt: "desc" },
  });
}

/**
 * Readable by the owner, an invited collaborator of any role, or anyone at
 * all once `visibility` is `"public"` — that last branch does not check
 * `publicRole`, because even a viewer-capped public link still has to read
 * the design to view it. `publicRole` only gates the write path, in
 * `saveDesign` below.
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
 * Returns a failure reason rather than a row when the save did not happen:
 * `"not-found"` for a row that is not the caller's — indistinguishable, on
 * purpose, from one that does not exist — and `"stale"` for a log that moved
 * under them.
 *
 * **The design and its history are written in one transaction.** That is what
 * makes a revert computed from the log sound: a log that is ahead of or behind
 * the `design` column produces inverses that do not compose back to the design
 * anybody is looking at. The `design` column is still authoritative for
 * loading; the log is the record of how it got there, and the two agree because
 * neither can land without the other.
 */
export async function saveDesign(
  input: SaveDesignInput,
): Promise<SaveDesignResult | SaveDesignFailure> {
  // Re-parsed even though the type says `Design`: this value arrived from a
  // client, and a client is not a trust boundary. This is what the schema being
  // canonical is *for*.
  const design = Design.parse(input.design);
  const workload = input.workload == null ? null : WorkloadSpec.parse(input.workload);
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
    // Read inside the transaction, and read the DESIGN as well as the tip: the
    // stored design is the state the caller's first pending command was applied
    // to, which is exactly what `appendHistory` needs for its snapshot rows.
    // Nothing else has to be sent for them.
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
 * Narrow on purpose. The workload is not part of the Design (invariant 4) and
 * has no command, so a change to it has nothing pending and used to go through
 * `saveDesign`'s no-history path — which writes the whole record, `design`
 * column included. In a room that column may already carry a peer's previewed
 * command, and writing it here would make that command durable with no log
 * entry behind it: the same divergence the autosave gate closes for edits,
 * arriving through the one change an edit-shaped gate cannot see.
 *
 * `updatedAt` still moves, because it did before and the design list reads it.
 */
export async function saveWorkload(
  userId: string,
  id: string,
  workload: WorkloadSpec,
): Promise<boolean> {
  const { count } = await getPrisma().design.updateMany({
    where: { id, ...writableBy(userId) },
    data: { workload: toJsonValue(workload) },
  });
  return count > 0;
}

/**
 * False when the design is not the caller's, or does not exist. Owner-only,
 * deliberately narrower than `saveDesign` — an invited or public editor can
 * change a design's content but not remove the row entirely. Flagged as an
 * assumption in the plan this shipped from, not a settled product decision.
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
 * The raw ingredients `designRoleFor` needs, for a design by id — deliberately
 * not scoped to a caller, unlike every other query in this file. Every Server
 * Action that calls this turns a `null` role into the same `notFound()` a
 * missing row would get, so "exists but you have no role" never becomes
 * observable to the caller — this is what makes an unscoped read safe to hand
 * back even though the check that follows hasn't run yet. `title` rides along
 * because the one caller that needs to notify someone (`inviteCollaborator`)
 * would otherwise need a second query for it. `owner` and
 * `collaborators[].name`/`email` ride along the same way for `SharePanel`,
 * which lists everyone with access by name — only `designRoleFor` reads
 * `userId`/`role` off these, and it ignores the rest.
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
    // Prisma nests each joined row under `user`; flattened here so a caller
    // never has to know a `Design`, a `DesignCollaborator` and a `User` are
    // three tables. `owner` repeats `userId` rather than making the caller
    // pair the two — the list `SharePanel` draws is one shape per row.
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

/**
 * True on success. The caller must already hold `"owner"` or `"editor"` —
 * checked again here via `writableBy` rather than trusted from the Server
 * Action alone, matching every other mutation in this file.
 */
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
 * Invites or re-invites (upsert on the `[designId, userId]` unique
 * constraint — a second invite updates the role rather than duplicating a
 * row). `upsert` needs a unique where clause, which cannot also carry
 * `writableBy`'s condition on the *design* row rather than the collaborator
 * row being written — unlike this file's other mutations, permission and
 * target are two different tables, so this is a find-then-write rather than
 * one atomic statement. The window between them is a design's sharing
 * settings changing between two calls a fraction of a second apart, which
 * is not worth a transaction for an admin action like this one.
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
  workload?: WorkloadSpec | null;
}

/**
 * The design a signed-in visitor is mid-attempt on for one scenario — the
 * `Design` row `@@unique([userId, scenarioId])` guarantees is unique, not a
 * new storage shape (`docs/MILESTONE-9.md`).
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
 * Upsert rather than the create/update split `saveDesign` makes, because the
 * caller never knows in advance whether this scenario already has a row —
 * unlike a named design, there is no id to pass. The unique constraint is
 * what makes "insert or update the one row for this (user, scenario)" a
 * single statement rather than a read-then-write race.
 */
export async function saveScenarioDesign(input: SaveScenarioDesignInput): Promise<DesignRecord> {
  const design = Design.parse(input.design);
  const workload = input.workload == null ? null : WorkloadSpec.parse(input.workload);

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
