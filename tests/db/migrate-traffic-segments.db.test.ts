import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { hashDesign } from "@/design/content-hash";
import { getPrisma } from "@/shared/infra/prisma";

import {
  migrateDesignJson,
  migrateWorkloadJson,
  planMigration,
} from "../../scripts/migrate-traffic-segments";

import type { Design } from "@/design/design";

/**
 * Integration tests against a real Postgres — `pnpm exec prisma dev` then
 * `pnpm test:db`, same gate as `tests/db/designs.db.test.ts`.
 *
 * The rows here are inserted with a raw `prisma.design.create`, bypassing
 * `saveDesign`'s Zod-gated write path entirely — the whole point is to plant
 * old-shaped (`classes`/`byClass`) JSON that the current schema would refuse,
 * exactly what an existing production row looks like before this script runs.
 */

const prisma = getPrisma();

beforeEach(async () => {
  await prisma.design.deleteMany();
  await prisma.user.deleteMany();
});

afterAll(async () => {
  await prisma.design.deleteMany();
  await prisma.user.deleteMany();
  await prisma.$disconnect();
});

const oldShapedDesign = (id: string) => ({
  schema: "sdc/design@1",
  id,
  title: "Old shape",
  nodes: [
    { id: "client", component: "traffic.client", replicas: 1 },
    { id: "api", component: "compute.app_server", replicas: 2 },
  ],
  edges: [
    {
      id: "client-api",
      from: { node: "client" },
      to: { node: "api" },
      mode: "sync",
      fanout: { byClass: { reads: 1, writes: 3 } },
      retry: { byClass: { writes: { attempts: 2 } } },
    },
  ],
});

const oldShapedWorkload = () => ({
  rps: 1000,
  classes: [
    { id: "reads", label: "Reads", source: "client", rate: { share: 0.8 } },
    { id: "writes", label: "Writes", source: "client", rate: { share: 0.2 }, kind: "write" },
  ],
  profiles: [{ id: "quiet", label: "Quiet", rps: 100, classes: [{ id: "reads" }] }],
});

describe("the pure JSON transform", () => {
  it("renames classes to segments at the top level and inside each profile", () => {
    const migrated = migrateWorkloadJson(oldShapedWorkload());

    expect(migrated).toMatchObject({
      segments: [
        { id: "reads", label: "Reads" },
        { id: "writes", label: "Writes" },
      ],
      profiles: [{ id: "quiet", segments: [{ id: "reads" }] }],
    });
    expect(migrated).not.toHaveProperty("classes");
  });

  it("renames byClass to bySegment on every per-segment edge field", () => {
    const migrated = migrateDesignJson(oldShapedDesign("x")) as { edges: unknown[] };

    expect(migrated.edges[0]).toMatchObject({
      fanout: { bySegment: { reads: 1, writes: 3 } },
      retry: { bySegment: { writes: { attempts: 2 } } },
    });
    expect(migrated.edges[0]).not.toHaveProperty("fanout.byClass");
  });

  it("leaves an already-migrated shape untouched", () => {
    const alreadyNew = { rps: 1000, segments: [{ id: "reads" }] };
    expect(migrateWorkloadJson(alreadyNew)).toEqual(alreadyNew);
  });
});

describe("planMigration against a real row", () => {
  it("rewrites an old-shaped row and recomputes its content hash", async () => {
    const user = await prisma.user.create({
      data: { email: "migrate@example.test", name: "migrate@example.test" },
    });
    const design = oldShapedDesign("row-1");
    const workload = oldShapedWorkload();

    // Planted directly — `saveDesign` would refuse this shape outright, which
    // is exactly the point: this is what a pre-migration production row is.
    const row = await prisma.design.create({
      data: {
        id: design.id,
        userId: user.id,
        title: design.title,
        design,
        workload,
        contentHash: "stale-hash-from-before-the-rename",
      },
    });

    const plan = await planMigration(row);

    expect(plan.changed).toBe(true);
    expect(plan.designChanged).toBe(true);
    expect(plan.workloadChanged).toBe(true);
    expect(plan.hashChanged).toBe(true);
    // The recomputed hash is the real thing, not a placeholder — it has to
    // match hashing the migrated design directly, or the script would be
    // writing back a number nothing else agrees with.
    expect(plan.contentHash).toBe(await hashDesign(plan.design));
  });

  it("reports nothing changed for a row already in the new shape", async () => {
    const user = await prisma.user.create({
      data: { email: "already-migrated@example.test", name: "already-migrated@example.test" },
    });
    const design = {
      schema: "sdc/design@1",
      id: "row-2",
      title: "Already new",
      nodes: [{ id: "client", component: "traffic.client", replicas: 1 }],
      edges: [],
    } satisfies Design;
    const workload = {
      rps: 500,
      segments: [{ id: "default", label: "Default", source: "client", rate: { share: 1 } }],
    };
    const contentHash = await hashDesign(design);

    const row = await prisma.design.create({
      data: { id: design.id, userId: user.id, title: design.title, design, workload, contentHash },
    });

    const plan = await planMigration(row);

    expect(plan.changed).toBe(false);
    expect(plan.designChanged).toBe(false);
    expect(plan.workloadChanged).toBe(false);
    expect(plan.hashChanged).toBe(false);
  });
});
