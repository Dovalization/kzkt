import "fake-indexeddb/auto";

import IdbBackend from "@isomorphic-git/lightning-fs/src/IdbBackend.js";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { isEncryptedFile } from "@/workspace/encrypted-file";
import {
  buildLocalDesignsBackup,
  migrateToEncryption,
  readEncryptionState,
} from "@/workspace/storage/encryption-migration";
import { getWorkspaceDatabaseName, getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit, readHeadOid } from "@/workspace/storage/history";
import { initRepository, readFile, writeFile } from "@/workspace/storage/working-tree";

const REPOSITORY = "local-0f8e4c2a-1b3d-4e5f-8a9b-0c1d2e3f4a5b";
const DESIGN = "checkout.design.yaml";
const COMMITTED = "title: Checkout\n";
const EDITED = "title: Checkout, edited\n";
const AUTHOR = { name: "Ada", email: "ada@example.com" };

interface StoredFile {
  path: string;
  inode: number;
}

const listFiles = async (workspaceId: string, folder = "/"): Promise<StoredFile[]> => {
  const fs = getWorkspaceFilesystem(workspaceId).promises;
  const nested = await Promise.all(
    (await fs.readdir(folder)).map(async (name) => {
      const path = folder === "/" ? `/${name}` : `${folder}/${name}`;
      const stat = await fs.lstat(path);
      if (stat.isDirectory()) return await listFiles(workspaceId, path);
      return [{ path, inode: Number(stat.ino) }];
    }),
  );
  return nested.flat();
};

const openStoredFiles = (workspaceId: string) => {
  const storeName = getWorkspaceDatabaseName(workspaceId);
  return new IdbBackend(storeName, `${storeName}_files`);
};

/**
 * A repository with a commit and an edit on top, kept as a workspace from before ADR-047 kept it:
 * every file's content in plain bytes.
 */
const createPlainWorkspace = async (workspaceId: string): Promise<StoredFile[]> => {
  await initRepository(workspaceId, REPOSITORY);
  await writeFile(workspaceId, REPOSITORY, DESIGN, COMMITTED);
  await commit(workspaceId, REPOSITORY, "Add checkout", AUTHOR);
  await writeFile(workspaceId, REPOSITORY, DESIGN, EDITED);

  const files = await listFiles(workspaceId);
  const fs = getWorkspaceFilesystem(workspaceId).promises;
  const stored = openStoredFiles(workspaceId);
  for (const file of files) {
    await stored.writeFile(file.inode, new Uint8Array(await fs.readFile(file.path)));
  }
  return files;
};

const readStoredKinds = async (workspaceId: string, files: StoredFile[]) => {
  const stored = openStoredFiles(workspaceId);
  const bytes = await Promise.all(files.map((file) => stored.readFile(file.inode)));
  return bytes.map((each) => (each && isEncryptedFile(each) ? "encrypted" : "plain"));
};

describe("a workspace kept before its files were encrypted", () => {
  it("counts its plain files, and an encrypted workspace has none", async () => {
    const files = await createPlainWorkspace("plain-count");
    expect(await readEncryptionState("plain-count")).toEqual({
      kind: "plain-files",
      count: files.length,
    });

    await initRepository("encrypted-only", REPOSITORY);
    expect(await readEncryptionState("encrypted-only")).toEqual({ kind: "encrypted-only" });
  });

  it("backs up as a tar archive that git reads, the uncommitted edit included", async () => {
    await createPlainWorkspace("backed-up");
    const backup = await buildLocalDesignsBackup("backed-up", 1_797_000_000);

    const folder = mkdtempSync(join(tmpdir(), "kzkt-backup-"));
    writeFileSync(join(folder, "backup.tar"), backup);
    execFileSync("tar", ["-xf", "backup.tar"], { cwd: folder });
    const repository = join(folder, REPOSITORY);
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", repository, ...args], { encoding: "utf8" });

    expect(readFileSync(join(repository, DESIGN), "utf8")).toBe(EDITED);
    expect(git("log", "--format=%s")).toBe("Add checkout\n");
    expect(git("show", `HEAD:${DESIGN}`)).toBe(COMMITTED);
  });

  it("is encrypted in place and sealed, and still opens with its history and its edit", async () => {
    const files = await createPlainWorkspace("migrated");
    const before = await readHeadOid("migrated", REPOSITORY);

    await migrateToEncryption("migrated", "downloaded");

    expect(new Set(await readStoredKinds("migrated", files))).toEqual(new Set(["encrypted"]));
    expect(await readEncryptionState("migrated")).toEqual({ kind: "sealed" });
    expect(await readFile("migrated", REPOSITORY, DESIGN)).toBe(EDITED);
    expect(await readHeadOid("migrated", REPOSITORY)).toBe(before);
  });

  it("finishes a migration that stopped part of the way", async () => {
    const files = await createPlainWorkspace("stopped");
    const [first] = files;
    const fs = getWorkspaceFilesystem("stopped").promises;
    if (first === undefined) throw new Error("The workspace has no files");
    await fs.writeFile(first.path, await fs.readFile(first.path));
    await fs.flush();
    expect(await readEncryptionState("stopped")).toEqual({
      kind: "plain-files",
      count: files.length - 1,
    });

    await migrateToEncryption("stopped", "downloaded");
    const migrated = await listFiles("stopped");
    expect(new Set(await readStoredKinds("stopped", migrated))).toEqual(new Set(["encrypted"]));
  });

  it("refuses a plain file once it is sealed", async () => {
    await createPlainWorkspace("sealed");
    await migrateToEncryption("sealed", "downloaded");
    const { ino } = await getWorkspaceFilesystem("sealed").promises.stat(
      `/${REPOSITORY}/${DESIGN}`,
    );
    await openStoredFiles("sealed").writeFile(Number(ino), new TextEncoder().encode(EDITED));

    await expect(
      getWorkspaceFilesystem("sealed").promises.readFile(`/${REPOSITORY}/${DESIGN}`),
    ).rejects.toThrow(/not encrypted/);
  });

  it("leaves no plain content of a file that is written while the store is encrypted", async () => {
    const files = await createPlainWorkspace("rewritten");
    const design = files.find(({ path }) => path.endsWith(DESIGN));
    if (design === undefined) throw new Error("The workspace has no design");
    const migrating = migrateToEncryption("rewritten", "downloaded");
    await getWorkspaceFilesystem("rewritten").promises.writeFile(design.path, COMMITTED, "utf8");
    await migrating;

    expect(await openStoredFiles("rewritten").readFile(design.inode)).toBeUndefined();
    expect(await readFile("rewritten", REPOSITORY, DESIGN)).toBe(COMMITTED);
  });

  it("says that it failed where the browser takes a write and then aborts it", async () => {
    await createPlainWorkspace("aborted");
    const put = IDBObjectStore.prototype.put;
    const filesStore = `${getWorkspaceDatabaseName("aborted")}_files`;
    const aborting = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
      this: IDBObjectStore,
      ...args
    ) {
      const request = put.apply(this, args);
      if (this.name === filesStore) {
        request.addEventListener("success", () => {
          this.transaction.abort();
        });
      }
      return request;
    });

    await expect(migrateToEncryption("aborted", "downloaded")).rejects.toThrow("Could not encrypt");
    aborting.mockRestore();
  });

  it("keeps a write from another tab that lands while a file is encrypted", async () => {
    const fs = getWorkspaceFilesystem("concurrent").promises;
    await fs.writeFile("/note.txt", "before", "utf8");
    const { ino } = await fs.stat("/note.txt");
    await openStoredFiles("concurrent").writeFile(Number(ino), new TextEncoder().encode("before"));

    const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    const otherTab = { hasWritten: false };
    const spy = vi.spyOn(crypto.subtle, "encrypt").mockImplementation(async (...args) => {
      if (!otherTab.hasWritten) {
        otherTab.hasWritten = true;
        await fs.writeFile("/note.txt", "after", "utf8");
      }
      return await encrypt(...args);
    });

    await migrateToEncryption("concurrent", "downloaded");
    spy.mockRestore();

    expect(otherTab.hasWritten).toBe(true);
    expect(await fs.readFile("/note.txt", "utf8")).toBe("after");
  });
});

describe("a file that changes each time it is encrypted", () => {
  it("fails the migration, keeps the last content and does not seal the store", async () => {
    const fs = getWorkspaceFilesystem("restless").promises;
    await fs.writeFile("/note.txt", "content 0", "utf8");
    const { ino } = await fs.stat("/note.txt");
    const stored = openStoredFiles("restless");
    const writePlain = (text: string) =>
      stored.writeFile(Number(ino), new TextEncoder().encode(text));
    await writePlain("content 0");

    // The same length each time, so only a look at each byte sees the change.
    const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    const otherWriter = { writes: 0 };
    const spy = vi.spyOn(crypto.subtle, "encrypt").mockImplementation(async (...args) => {
      otherWriter.writes += 1;
      await writePlain(`content ${otherWriter.writes.toString()}`);
      return await encrypt(...args);
    });

    await expect(migrateToEncryption("restless", "downloaded")).rejects.toThrow("kept changing");
    spy.mockRestore();

    expect(otherWriter.writes).toBe(3);
    expect(await fs.readFile("/note.txt", "utf8")).toBe("content 3");
    expect(await readEncryptionState("restless")).toEqual({ kind: "plain-files", count: 1 });
  });
});
