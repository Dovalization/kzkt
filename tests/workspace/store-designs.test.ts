import "fake-indexeddb/auto";

import { toDesignPath } from "kzkt/design/format/discover";
import { parseDesignText } from "kzkt/design/format/text";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { readStoreDesigns } from "@/components/workspace/use-store-designs";
import { toRepositoryId } from "@/workspace/repository";
import { createDesignWithoutRemote } from "@/workspace/storage/design-without-remote";
import { commit } from "@/workspace/storage/history";
import { writeOrigin } from "@/workspace/storage/remote";
import { initRepository, readFile, writeFile } from "@/workspace/storage/working-tree";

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
const EARLIER_MS = Date.UTC(2026, 11, 1, 12);
const LATER_MS = Date.UTC(2026, 11, 2, 12);

const createDesignAt = async (workspaceId: string, title: string, id: string, atMs: number) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(atMs);
  try {
    return await createDesignWithoutRemote(workspaceId, {
      title,
      author: AUTHOR,
      createId: () => id,
    });
  } finally {
    vi.useRealTimers();
  }
};

beforeEach(() => {
  heldKey.current = createKey(1);
});

describe("the designs of a store", () => {
  it("lists the newest first, with the title and the node count from each file", async () => {
    const workspaceId = "store-designs-order";
    await createDesignAt(workspaceId, "Older checkout", "older", EARLIER_MS);
    const newer = await createDesignAt(workspaceId, "Newer feed", "newer", LATER_MS);

    const rows = await readStoreDesigns(workspaceId);

    expect(rows.map((row) => (row.kind === "design" ? row.title : "sealed"))).toEqual([
      "Newer feed",
      "Older checkout",
    ]);
    const text = await readFile(workspaceId, newer.repositoryId, toDesignPath(newer.design));
    const nodeCount = Object.keys(parseDesignText(text ?? "").document.nodes).length;
    expect(rows[0]).toMatchObject({ kind: "design", nodeCount, editedAtMs: LATER_MS });
  });

  it("names a design by its file when the file cannot be read", async () => {
    const workspaceId = "store-designs-unreadable";
    await initRepository(workspaceId, "broken");
    await writeFile(workspaceId, "broken", "orders.design.yaml", "not: a design\n");
    await commit(workspaceId, "broken", "start", AUTHOR);

    const rows = await readStoreDesigns(workspaceId);

    expect(rows).toMatchObject([{ kind: "design", title: "orders", nodeCount: undefined }]);
  });

  it("leaves out a repository with a remote, which its host lists", async () => {
    const workspaceId = "store-designs-clone";
    await createDesignAt(workspaceId, "Kept here", "here", EARLIER_MS);
    // The id of a clone comes from its address. An id that starts with "local-" is a design that
    // started here, and it is listed also where a refused publish left it a remote.
    const origin = { gitProvider: "github", host: "github.com", projectPath: "acme/platform" };
    const cloneId = toRepositoryId(origin);
    await initRepository(workspaceId, cloneId);
    await writeFile(workspaceId, cloneId, toDesignPath("cloned"), "title: Cloned\n");
    await commit(workspaceId, cloneId, "Add cloned", AUTHOR);
    await writeOrigin(workspaceId, cloneId, origin);

    const rows = await readStoreDesigns(workspaceId);

    expect(rows.map((row) => (row.kind === "design" ? row.title : "sealed"))).toEqual([
      "Kept here",
    ]);
  });

  it("lists a repository sealed with an earlier key as one row, after the designs", async () => {
    const workspaceId = "store-designs-sealed";
    await createDesignAt(workspaceId, "Old checkout", "old", LATER_MS);
    heldKey.current = createKey(2);
    await createDesignAt(workspaceId, "New checkout", "new", EARLIER_MS);

    const rows = await readStoreDesigns(workspaceId);

    expect(rows.map((row) => row.kind)).toEqual(["design", "sealed"]);
  });
});
