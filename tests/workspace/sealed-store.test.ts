import "fake-indexeddb/auto";

import { describe, expect, it, vi } from "vitest";

import { readTakenNames } from "@/components/designs/taken-names";
import { createDesignWithoutRemote } from "@/workspace/storage/design-without-remote";
import {
  isReadableRepository,
  readRepositories,
  removeRepository,
} from "@/workspace/storage/workspace";

/**
 * A store whose key changed since it was sealed. The first key writes the old design, and the
 * second key is what the server hands out after `WORKSPACE_KEY_SECRET` changes.
 */

const heldKey = vi.hoisted(() => ({ current: undefined as Promise<CryptoKey> | undefined }));

vi.mock("@/workspace/storage/workspace-key", () => ({
  readWorkspaceKey: () => heldKey.current,
  clearWorkspaceKeys: () => false,
}));

const createKey = (fill: number): Promise<CryptoKey> =>
  crypto.subtle.importKey("raw", new Uint8Array(32).fill(fill), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);

const AUTHOR = { name: "Ada", email: "ada@example.com" };

const createDesign = (workspaceId: string, title: string, id: string) =>
  createDesignWithoutRemote(workspaceId, { title, author: AUTHOR, createId: () => id });

/** One design sealed with the first key, then the key changes and a second design is made. */
const createSealedAndNewDesigns = async (workspaceId: string): Promise<void> => {
  heldKey.current = createKey(1);
  await createDesign(workspaceId, "Old checkout", "old");
  heldKey.current = createKey(2);
  await createDesign(workspaceId, "New checkout", "new");
};

describe("a store whose key changed since it was sealed", () => {
  it("lists the old design as unreadable, with its name, beside a readable new one", async () => {
    await createSealedAndNewDesigns("sealed-list");

    const repositories = await readRepositories("sealed-list");
    const old = repositories.find(({ repository }) => repository.id === "local-old");
    const created = repositories.find(({ repository }) => repository.id === "local-new");

    expect(old).toMatchObject({
      isReadable: false,
      designs: ["old-checkout"],
      branch: undefined,
      origin: undefined,
    });
    expect(old?.repository.name).toBe("old-checkout");
    expect(created).toMatchObject({ isReadable: true, designs: ["new-checkout"], branch: "main" });
  });

  it("keeps the old name taken, so an import beside it picks another", async () => {
    await createSealedAndNewDesigns("sealed-names");

    expect(await readTakenNames("sealed-names")).toEqual(new Set(["old-checkout", "new-checkout"]));
  });

  it("makes a new design with no read of the old one", async () => {
    heldKey.current = createKey(1);
    await createDesign("sealed-create", "Old checkout", "old");
    heldKey.current = createKey(2);

    await expect(createDesign("sealed-create", "Another", "another")).resolves.toMatchObject({
      design: "another",
    });
    expect(await isReadableRepository("sealed-create", "local-another")).toBe(true);
    expect(await isReadableRepository("sealed-create", "local-old")).toBe(false);
  });

  it("removes the unreadable design without its key", async () => {
    await createSealedAndNewDesigns("sealed-remove");

    expect(await removeRepository("sealed-remove", "local-old")).toBe(true);
    expect(
      (await readRepositories("sealed-remove")).map(({ repository }) => repository.id),
    ).toEqual(["local-new"]);
  });

  it("reads every design again once the key is back", async () => {
    await createSealedAndNewDesigns("sealed-back");
    heldKey.current = createKey(1);

    const [old] = (await readRepositories("sealed-back")).filter(
      ({ repository }) => repository.id === "local-old",
    );
    expect(old).toMatchObject({ isReadable: true, branch: "main" });
  });
});
