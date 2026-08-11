import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { findUserByEmail } from "@/shared/infra/accounts";
import { getPrisma } from "@/shared/infra/prisma";

const prisma = getPrisma();

const createUser = async (email: string) => prisma.user.create({ data: { email, name: email } });

beforeEach(async () => {
  await prisma.user.deleteMany();
});

afterAll(async () => {
  await prisma.user.deleteMany();
  await prisma.$disconnect();
});

describe("findUserByEmail", () => {
  it("resolves an existing account, with the fields a fresh invite row needs", async () => {
    const alice = await createUser("alice@example.test");

    expect(await findUserByEmail(alice.email ?? "")).toEqual({
      id: alice.id,
      name: alice.name,
      image: null,
    });
  });

  it("returns null for an email with no account", async () => {
    expect(await findUserByEmail("nobody@example.test")).toBeNull();
  });
});
