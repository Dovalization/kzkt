import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createSeedDesign } from "@/design/new-design";
import {
  deleteDesign,
  type DesignRecord,
  getDesign,
  listDesigns,
  saveDesign,
  type SaveDesignInput,
} from "@/design/storage/designs";
import { getPrisma } from "@/shared/infra/prisma";

/**
 * Integration tests against a real Postgres.
 *
 * Separate from the default suite because they need a database:
 * `pnpm exec prisma dev` then `pnpm test:db`. They are not gated behind a
 * skip-if-missing check, because a test that silently does not run is worse
 * than one that is honestly absent — and what is tested here is authorization,
 * which is exactly what you do not want quietly unverified.
 *
 * They are also not mocked. A mocked Prisma would only assert the shape of a
 * where-clause, which is a test of the mock. The claim worth proving is that
 * Postgres will not hand user A a row belonging to user B, and only Postgres
 * can settle that.
 */

const prisma = getPrisma();

const createUser = async (email: string) => prisma.user.create({ data: { email, name: email } });

/**
 * Narrows away the null that means "not yours, or not there". The house style
 * forbids non-null assertions, and this is better than one anyway: a save that
 * unexpectedly returns null fails with a sentence instead of a TypeError three
 * lines later.
 */
const saveOrFail = async (input: SaveDesignInput): Promise<DesignRecord> => {
  const design = await saveDesign(input);
  if (design === null) throw new Error(`Expected to save a design for user ${input.userId}`);
  return design;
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

    expect(attempt).toBeNull();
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
    expect(loaded?.contentHash).toBe(saved.contentHash);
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
