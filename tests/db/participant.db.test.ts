import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { createSeedDesign } from "@/design/new-design";
import { addCollaborator, saveDesign, setVisibility } from "@/design/storage/designs";
import { participantFor } from "@/realtime/storage/participant";
import { loadComponentRegistry } from "@/registry/loader";
import { getPrisma } from "@/shared/infra/prisma";

/**
 * Who a connection says it is, against a real database.
 *
 * A db test rather than a unit one because the whole question is which ROW an
 * identity comes from, and a mock would only assert that the code reads the
 * fields it reads.
 *
 * This exists because of a bug two live sessions found and no test would have:
 * the owner's name and avatar were reached by `??` from a collaborator's, which
 * is not a fallback but a substitution — every collaborator without a picture
 * of their own was rendered wearing the owner's face, on every screen in the
 * room.
 */

loadComponentRegistry();

const prisma = getPrisma();

const design = async (ownerId: string) => {
  const saved = await saveDesign({
    userId: ownerId,
    design: createSeedDesign(() => crypto.randomUUID(), "Shared"),
  });
  if (typeof saved === "string") throw new Error(`expected a design, got "${saved}"`);
  return saved.record.id;
};

beforeEach(async () => {
  await prisma.design.deleteMany();
  await prisma.user.deleteMany();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("participantFor", () => {
  it("gives a collaborator their own identity, not the owner's", async () => {
    const owner = await prisma.user.create({
      data: { email: "owner@example.test", name: "Olive Owner", image: "https://img/owner.png" },
    });
    // No image of their own, which is the case that was broken.
    const editor = await prisma.user.create({
      data: { email: "editor@example.test", name: "Eddie Editor" },
    });
    const designId = await design(owner.id);
    await addCollaborator(owner.id, designId, editor.id, "editor");

    const self = await participantFor(designId, editor.id);

    expect(self).toMatchObject({ userId: editor.id, name: "Eddie Editor", role: "editor" });
    expect(self?.image).toBeNull();
  });

  it("still gives the owner theirs", async () => {
    const owner = await prisma.user.create({
      data: { email: "owner@example.test", name: "Olive Owner", image: "https://img/owner.png" },
    });
    const designId = await design(owner.id);

    expect(await participantFor(designId, owner.id)).toMatchObject({
      name: "Olive Owner",
      image: "https://img/owner.png",
      role: "owner",
    });
  });

  /**
   * Nothing reads a public visitor's user row, so there is no name to give —
   * and borrowing the owner's would be the same bug in its worst form, since
   * anyone with the link would arrive wearing the owner's face.
   */
  it("leaves a public-link visitor unnamed rather than borrowing the owner's face", async () => {
    const owner = await prisma.user.create({
      data: { email: "owner@example.test", name: "Olive Owner", image: "https://img/owner.png" },
    });
    const stranger = await prisma.user.create({ data: { email: "stranger@example.test" } });
    const designId = await design(owner.id);
    await setVisibility(owner.id, designId, "public", "editor");

    const self = await participantFor(designId, stranger.id);

    expect(self).toMatchObject({ userId: stranger.id, role: "editor" });
    expect(self?.name).toBeNull();
    expect(self?.image).toBeNull();
  });

  it("refuses somebody with no access at all", async () => {
    const owner = await prisma.user.create({ data: { email: "owner@example.test" } });
    const stranger = await prisma.user.create({ data: { email: "stranger@example.test" } });

    expect(await participantFor(await design(owner.id), stranger.id)).toBeNull();
  });
});
