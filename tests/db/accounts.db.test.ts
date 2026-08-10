import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { findUserIdByEmail } from "@/shared/infra/accounts";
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

describe("findUserIdByEmail", () => {
  it("resolves an existing account", async () => {
    const alice = await createUser("alice@example.test");

    expect(await findUserIdByEmail(alice.email ?? "")).toBe(alice.id);
  });

  it("returns null for an email with no account", async () => {
    expect(await findUserIdByEmail("nobody@example.test")).toBeNull();
  });
});
