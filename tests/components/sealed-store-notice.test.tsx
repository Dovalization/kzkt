import "fake-indexeddb/auto";

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { EncryptLocalDesigns } from "@/components/workspace/encrypt-local-designs";
import { createDesignWithoutRemote } from "@/workspace/storage/design-without-remote";
import { migrateToEncryption, readEncryptionState } from "@/workspace/storage/encryption-migration";
import { readRepositories } from "@/workspace/storage/workspace";

/**
 * A store sealed with a key that the server no longer hands out. The first key seals it, and the
 * second is the key after `WORKSPACE_KEY_SECRET` changes.
 */

const heldKey = vi.hoisted(() => ({ current: undefined as Promise<CryptoKey> | undefined }));

vi.mock("@/workspace/storage/workspace-key", () => ({
  readWorkspaceKey: () => heldKey.current,
  clearWorkspaceKeys: () => false,
}));

vi.mock("@/components/designs/save-as-file", () => ({ saveAsFile: vi.fn() }));

const createKey = (fill: number): Promise<CryptoKey> =>
  crypto.subtle.importKey("raw", new Uint8Array(32).fill(fill), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);

const AUTHOR = { name: "Ada", email: "ada@example.com" };

const storeOf = (workspaceId: string) => ({ workspaceId, addressSegment: "ada" });

const createDesign = (workspaceId: string, title: string, id: string) =>
  createDesignWithoutRemote(workspaceId, { title, author: AUTHOR, createId: () => id });

/** An old design sealed with the first key, and a new design made after the key changed. */
const createSealedAndNewDesigns = async (workspaceId: string): Promise<void> => {
  heldKey.current = createKey(1);
  await createDesign(workspaceId, "Old checkout", "old");
  await migrateToEncryption(workspaceId, "nothing-to-copy");
  heldKey.current = createKey(2);
  await createDesign(workspaceId, "New checkout", "new");
};

describe("the notice for a store sealed with an earlier key", () => {
  it("says so, and says what stays", async () => {
    await createSealedAndNewDesigns("notice-says");
    render(<EncryptLocalDesigns store={storeOf("notice-says")} />);

    expect(
      await screen.findByRole("region", {
        name: "Your local designs are sealed with an earlier key",
      }),
    ).toHaveTextContent(
      "These designs were sealed with an earlier key, and this browser can’t read them. The server’s key has changed. If it changes back, this browser can read them again. A design that was pushed to a remote keeps its copy there.",
    );
    expect(await readEncryptionState("notice-says")).toEqual({ kind: "other-key" });
  });

  it("asks first, and Keep takes the question back", async () => {
    await createSealedAndNewDesigns("notice-asks");
    render(<EncryptLocalDesigns store={storeOf("notice-asks")} />);

    await userEvent.click(await screen.findByRole("button", { name: "Remove these designs" }));
    expect(
      screen.getByText("Remove 1 design from this browser? Nothing can bring them back."),
    ).toBeTruthy();
    expect((await readRepositories("notice-asks")).length).toBe(2);

    await userEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(screen.getByRole("button", { name: "Remove these designs" })).toBeTruthy();
    expect((await readRepositories("notice-asks")).length).toBe(2);
  });

  it("removes only the designs it cannot read, then seals the store with the new key", async () => {
    await createSealedAndNewDesigns("notice-removes");
    render(<EncryptLocalDesigns store={storeOf("notice-removes")} />);

    await userEvent.click(await screen.findByRole("button", { name: "Remove these designs" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Removed 1 design.");
    expect(
      (await readRepositories("notice-removes")).map(({ repository }) => repository.id),
    ).toEqual(["local-new"]);
    expect(await readEncryptionState("notice-removes")).toEqual({ kind: "sealed" });
  });

  it("seals a store with nothing unreadable again, and shows nothing", async () => {
    heldKey.current = createKey(1);
    await migrateToEncryption("notice-empty", "nothing-to-copy");
    heldKey.current = createKey(2);
    const { container } = render(<EncryptLocalDesigns store={storeOf("notice-empty")} />);

    await waitFor(async () => {
      expect(await readEncryptionState("notice-empty")).toEqual({ kind: "sealed" });
    });
    expect(container).toBeEmptyDOMElement();
  });
});
