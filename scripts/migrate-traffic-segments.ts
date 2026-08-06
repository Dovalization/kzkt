/**
 * One-off data migration for the traffic-segment rename.
 *
 * Rewrites existing `designs` rows in place: `workload.classes` (and each
 * `profiles[].classes`) becomes `segments`, and the `byClass` wrapper key
 * inside any edge's `fanout`/`share`/`timeoutMs`/`retry` becomes `bySegment`.
 * The app code no longer accepts the old spellings at all — this is a
 * forward-only rewrite, not a backward-compatibility shim, matching the
 * explicit call to skip dual-schema support.
 *
 * No `prisma/migrations/*.sql` DDL is involved: nothing about
 * `prisma/schema.prisma`'s `design`/`workload` `Json` columns changes, only
 * key spellings at variable depth inside them — not a fixed path a single
 * `jsonb_set` can target, so this is a plain-object rewrite in TypeScript
 * instead of a second, SQL-side reimplementation of the same transform.
 *
 * `workload.classes`→`segments` never changes a design's content hash —
 * `WorkloadSpec` is a sibling of `Design`, excluded from `hashDesign`
 * entirely (invariant 4). The `byClass`→`bySegment` rename genuinely does,
 * for any edge that ever had a real per-segment override (a plain scalar
 * edge is unaffected) — so this script recomputes and rewrites
 * `content_hash` for every row, not just the ones with edge changes, as
 * cheap insurance against drift.
 *
 * Run manually, once, ahead of or alongside deploying the renamed app code —
 * there is no back-compat window, so a row still in the old shape fails to
 * parse the moment the new code reads it:
 *
 *   tsx scripts/migrate-traffic-segments.ts [--dry-run]
 *
 * Cannot reuse `getPrisma()` (`src/shared/infra/prisma.ts`) or
 * `src/design/storage/designs.ts` — both start with `import "server-only"`,
 * which throws unconditionally outside the `"react-server"` export
 * condition that a plain `tsx` invocation never sets. This builds its own
 * client instead, mirroring `prisma.config.ts`'s existing precedent for
 * exactly this problem.
 */
import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@prisma/client";

import { hashDesign } from "../src/design/content-hash";
import { Design } from "../src/design/design";
import { WorkloadSpec } from "../src/simulation/workload";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const renameKey = (
  record: Record<string, unknown>,
  from: string,
  to: string,
): Record<string, unknown> => {
  if (!(from in record)) return record;
  const { [from]: value, ...rest } = record;
  return { ...rest, [to]: value };
};

/** `workload.classes` → `segments`, at the top level and inside each profile. */
export const migrateWorkloadJson = (workload: unknown): unknown => {
  if (!isRecord(workload)) return workload;

  const renamed = renameKey(workload, "classes", "segments");
  if (!Array.isArray(renamed["profiles"])) return renamed;

  return {
    ...renamed,
    profiles: renamed["profiles"].map((profile) =>
      isRecord(profile) ? renameKey(profile, "classes", "segments") : profile,
    ),
  };
};

const PER_SEGMENT_FIELDS = ["fanout", "share", "timeoutMs", "retry"] as const;

/** One edge's `fanout`/`share`/`timeoutMs`/`retry`, each `byClass` → `bySegment`. */
const migrateEdgeJson = (edge: unknown): unknown => {
  if (!isRecord(edge)) return edge;

  return PER_SEGMENT_FIELDS.reduce<Record<string, unknown>>((next, field) => {
    const value = next[field];
    if (!isRecord(value)) return next;
    return { ...next, [field]: renameKey(value, "byClass", "bySegment") };
  }, edge);
};

/** `design.edges[]`, each edge's per-segment fields renamed. */
export const migrateDesignJson = (design: unknown): unknown => {
  if (!isRecord(design) || !Array.isArray(design["edges"])) return design;

  return { ...design, edges: design["edges"].map(migrateEdgeJson) };
};

/**
 * A round trip through JSON, same reasoning as `designs.ts`'s `toJsonValue`
 * (duplicated rather than imported — that file is `server-only`): these
 * values come from Zod, so this is what proves they're plain,
 * Prisma-representable data rather than an assertion nobody checked.
 */
const toJsonValue = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

export interface DesignRow {
  id: string;
  design: unknown;
  workload: unknown;
  contentHash: string;
}

export interface MigrationPlan {
  changed: boolean;
  designChanged: boolean;
  workloadChanged: boolean;
  hashChanged: boolean;
  design: Design;
  workload: WorkloadSpec | null;
  contentHash: string;
}

/**
 * The pure half: migrate one row's JSON, validate it against the new schema,
 * and decide whether anything actually needs writing back. No I/O — this is
 * what the migration script and its test both call.
 */
export async function planMigration(row: DesignRow): Promise<MigrationPlan> {
  const migratedDesignJson = migrateDesignJson(row.design);
  const migratedWorkloadJson = row.workload === null ? null : migrateWorkloadJson(row.workload);

  const design = Design.parse(migratedDesignJson);
  const workload = migratedWorkloadJson === null ? null : WorkloadSpec.parse(migratedWorkloadJson);
  const contentHash = await hashDesign(design);

  const designChanged = JSON.stringify(migratedDesignJson) !== JSON.stringify(row.design);
  const workloadChanged = JSON.stringify(migratedWorkloadJson) !== JSON.stringify(row.workload);
  const hashChanged = contentHash !== row.contentHash;

  return {
    changed: designChanged || workloadChanged || hashChanged,
    designChanged,
    workloadChanged,
    hashChanged,
    design,
    workload,
    contentHash,
  };
}

type RowOutcome = "changed" | "unchanged" | "failed";

/**
 * One row, migrated (or not) and logged. Returns rather than accumulates, so
 * `main` can total the run with `Array.filter` instead of counters mutated
 * across the loop.
 */
async function migrateRow(
  prisma: PrismaClient,
  row: DesignRow,
  isDryRun: boolean,
): Promise<RowOutcome> {
  try {
    const plan = await planMigration(row);
    if (!plan.changed) return "unchanged";

    const moved = [
      plan.designChanged && "design",
      plan.workloadChanged && "workload",
      plan.hashChanged && `content_hash (${row.contentHash} → ${plan.contentHash})`,
    ].filter(Boolean);
    console.log(`${row.id}: ${moved.join(", ")}`);

    if (isDryRun) return "changed";

    // A plain `update`, not `updateMany` scoped to an owner — this script
    // runs with full database access as an operator, not on a user's
    // behalf, so the per-request ownership convention doesn't apply here.
    await prisma.design.update({
      where: { id: row.id },
      data: {
        design: toJsonValue(plan.design),
        workload: plan.workload === null ? Prisma.JsonNull : toJsonValue(plan.workload),
        contentHash: plan.contentHash,
      },
    });
    return "changed";
  } catch (cause) {
    console.error(`${row.id}: failed — ${cause instanceof Error ? cause.message : String(cause)}`);
    return "failed";
  }
}

async function main(): Promise<void> {
  const isDryRun = process.argv.includes("--dry-run");
  const databaseUrl = process.env["DATABASE_URL"];
  if (!databaseUrl) {
    console.error("DATABASE_URL is not set — nothing to migrate against.");
    process.exitCode = 1;
    return;
  }

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

  const rows = await prisma.design.findMany({
    select: { id: true, design: true, workload: true, contentHash: true },
  });

  const outcomes = await Promise.all(rows.map((row) => migrateRow(prisma, row, isDryRun)));
  const countOf = (outcome: RowOutcome) => outcomes.filter((each) => each === outcome).length;
  const changed = countOf("changed");
  const unchanged = countOf("unchanged");
  const failed = countOf("failed");

  console.log(
    `\n${isDryRun ? "[dry run] " : ""}${String(changed)} changed, ${String(unchanged)} unchanged, ${String(failed)} failed, ${String(rows.length)} total.`,
  );

  await prisma.$disconnect();
  if (failed > 0) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
