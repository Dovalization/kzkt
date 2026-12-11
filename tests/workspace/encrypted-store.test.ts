import "fake-indexeddb/auto";

import IdbBackend from "@isomorphic-git/lightning-fs/src/IdbBackend.js";
import { describe, expect, it } from "vitest";

import {
  ENCRYPTION_OVERHEAD_BYTES,
  fromEncryptedFile,
  isEncryptedFile,
  toEncryptedFile,
} from "@/workspace/encrypted-file";
import { createEncryptedStore } from "@/workspace/storage/encrypted-store";
import { workspaceFilesystem, workspaceStoreName } from "@/workspace/storage/filesystem";
import { SHARED_WORKSPACE_ID } from "@/workspace/workspace";

const CONTENT = "title: Checkout\nnodes: {}\n";

const createKey = (fill: number): Promise<CryptoKey> =>
  crypto.subtle.importKey("raw", new Uint8Array(32).fill(fill), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);

/** The bytes IndexedDB holds for a file, read past LightningFS. */
const readStoredBytes = async (workspaceId: string, path: string) => {
  const { ino } = await workspaceFilesystem(workspaceId).promises.stat(path);
  const storeName = workspaceStoreName(workspaceId);
  return await new IdbBackend(storeName, `${storeName}_files`).readFile(ino as number);
};

const toText = (bytes: Uint8Array | undefined): string => new TextDecoder().decode(bytes);

describe("an encrypted file", () => {
  it("reads back as its content, and is longer by the header, the IV and the tag", async () => {
    const key = await createKey(1);
    const content = new TextEncoder().encode(CONTENT);
    const stored = await toEncryptedFile(key, content);

    expect(isEncryptedFile(stored)).toBe(true);
    expect(stored.length).toBe(content.length + ENCRYPTION_OVERHEAD_BYTES);
    expect(toText(await fromEncryptedFile(key, stored))).toBe(CONTENT);
  });

  it("refuses another key, a changed byte, and a key id it does not know", async () => {
    const stored = await toEncryptedFile(await createKey(1), new TextEncoder().encode(CONTENT));
    await expect(fromEncryptedFile(await createKey(2), stored)).rejects.toThrow(/another key/);

    const changed = stored.slice();
    changed[changed.length - 1] = (changed.at(-1) ?? 0) ^ 1;
    await expect(fromEncryptedFile(await createKey(1), changed)).rejects.toThrow(/another key/);

    const otherKeyId = stored.slice();
    otherKeyId[7] = 2;
    await expect(fromEncryptedFile(await createKey(1), otherKeyId)).rejects.toThrow(/newer kzkt/);
  });

  it("is told apart from a plain file, a git object and an index", () => {
    const zlibObject = Uint8Array.from([0x78, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
    const index = new TextEncoder().encode("DIRC\0\0\0\x02");

    for (const bytes of [new TextEncoder().encode(CONTENT), zlibObject, index]) {
      expect(isEncryptedFile(bytes)).toBe(false);
    }
  });
});

describe("an account's workspace", () => {
  it("keeps only ciphertext on disk, and reads back the content", async () => {
    const fs = workspaceFilesystem("account-on-disk").promises;
    await fs.writeFile("/design.yaml", CONTENT, "utf8");

    const stored = await readStoredBytes("account-on-disk", "/design.yaml");
    expect(stored && isEncryptedFile(stored)).toBe(true);
    expect(toText(stored)).not.toContain("Checkout");
    expect(await fs.readFile("/design.yaml", "utf8")).toBe(CONTENT);
    expect((await fs.stat("/design.yaml")).size).toBe(CONTENT.length);
  });

  it("still reads a file written before it was encrypted", async () => {
    const storeName = workspaceStoreName("account-before");
    const fs = workspaceFilesystem("account-before").promises;
    await fs.writeFile("/design.yaml", CONTENT, "utf8");
    const { ino } = await fs.stat("/design.yaml");
    await new IdbBackend(storeName, `${storeName}_files`).writeFile(
      ino as number,
      new TextEncoder().encode(CONTENT),
    );

    expect(await fs.readFile("/design.yaml", "utf8")).toBe(CONTENT);
  });

  it("cannot be read with another account's key", async () => {
    const storeName = "kzkt-workspace-two-keys";
    const writer = createEncryptedStore(storeName, () => createKey(1));
    const reader = createEncryptedStore(storeName, () => createKey(2));
    await writer.writeFile(1, new TextEncoder().encode(CONTENT));

    await expect(reader.readFile(1)).rejects.toThrow(/another key/);
  });
});

describe("the store this browser shares", () => {
  it("is not encrypted", async () => {
    const fs = workspaceFilesystem(SHARED_WORKSPACE_ID).promises;
    await fs.writeFile("/design.yaml", CONTENT, "utf8");

    expect(toText(await readStoredBytes(SHARED_WORKSPACE_ID, "/design.yaml"))).toBe(CONTENT);
  });
});
