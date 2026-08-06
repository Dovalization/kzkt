import "server-only";

// `Prisma` is both a namespace of types and a runtime value — `Prisma.JsonNull`
// is the sentinel that distinguishes a JSON `null` from an absent column.
import { Prisma } from "@prisma/client";

import { hashDesign } from "@/design/content-hash";
import { Design } from "@/design/design";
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
  contentHash: string;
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
}

/**
 * The `design` column is `Json` — Prisma types it as `JsonValue`, which is
 * honest: nothing about the database guarantees it still matches the schema.
 * A migration, a manual edit, or an older writer could all have left something
 * else there, so it is parsed on the way out rather than cast.
 */
const parseRow = (row: {
  id: string;
  title: string;
  contentHash: string;
  updatedAt: Date;
  design: Prisma.JsonValue;
  workload: Prisma.JsonValue | null;
}): DesignRecord => ({
  id: row.id,
  title: row.title,
  contentHash: row.contentHash,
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

export async function listDesigns(userId: string): Promise<DesignSummary[]> {
  return getPrisma().design.findMany({
    where: { userId },
    select: { id: true, title: true, contentHash: true, updatedAt: true },
    orderBy: { updatedAt: "desc" },
  });
}

export async function getDesign(userId: string, id: string): Promise<DesignRecord | null> {
  const row = await getPrisma().design.findFirst({ where: { id, userId } });
  return row === null ? null : parseRow(row);
}

/**
 * Returns null when an update targeted a row that is not the caller's — which
 * is indistinguishable, on purpose, from one that does not exist.
 */
export async function saveDesign(input: SaveDesignInput): Promise<DesignRecord | null> {
  // Re-parsed even though the type says `Design`: this value arrived from a
  // client, and a client is not a trust boundary. This is what the schema being
  // canonical is *for*.
  const design = Design.parse(input.design);
  const workload = input.workload == null ? null : WorkloadSpec.parse(input.workload);

  const record = {
    // Denormalised from the design rather than passed separately, so the column
    // and the document cannot disagree.
    title: design.title,
    design: toJsonValue(design),
    workload: workload === null ? Prisma.JsonNull : toJsonValue(workload),
    contentHash: await hashDesign(design),
  };

  if (input.id === undefined) {
    const created = await getPrisma().design.create({
      data: { ...record, userId: input.userId },
    });
    return parseRow(created);
  }

  const { count } = await getPrisma().design.updateMany({
    where: { id: input.id, userId: input.userId },
    data: record,
  });

  return count === 0 ? null : getDesign(input.userId, input.id);
}

/** False when the design is not the caller's, or does not exist. */
export async function deleteDesign(userId: string, id: string): Promise<boolean> {
  const { count } = await getPrisma().design.deleteMany({ where: { id, userId } });
  return count > 0;
}
