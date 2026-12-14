import { findEncryptedBackend, getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { removeRecentDesigns } from "@/workspace/storage/recent";
import { readRepositories, removeRepository } from "@/workspace/storage/workspace";
import { toTarArchive } from "@/workspace/tar-archive";

import type { EncryptedBackend, SealBackup } from "@/workspace/storage/encrypted-backend";

/**
 * The one-time encryption of an account's local designs that were kept before ADR-047.
 *
 * A file is encrypted where it is, so its name, size and time do not change, and git sees no edit.
 * The store is sealed only after every file is encrypted, and the seal records the backup.
 */

interface StoredFile {
  /** Absolute, as LightningFS names it. */
  path: string;
  inode: number;
}

export type EncryptionState =
  | { kind: "sealed" }
  /** The store was sealed with another key, and the key this tab holds does not open it. */
  | { kind: "other-key" }
  | { kind: "encrypted-only" }
  | { kind: "plain-files"; count: number };

const requireEncryptedBackend = (workspaceId: string): EncryptedBackend => {
  const store = findEncryptedBackend(workspaceId);
  if (store === undefined) throw new Error("The store this browser shares is not encrypted.");
  return store;
};

const listStoredFiles = async (workspaceId: string): Promise<StoredFile[]> => {
  const fs = getWorkspaceFilesystem(workspaceId).promises;

  const walk = async (folder: string): Promise<StoredFile[]> => {
    const names = await fs.readdir(folder);
    const nested = await Promise.all(
      names.map(async (name) => {
        const path = folder === "/" ? `/${name}` : `${folder}/${name}`;
        const stat = await fs.lstat(path);
        if (stat.isDirectory()) return await walk(path);
        return stat.isFile() ? [{ path, inode: Number(stat.ino) }] : [];
      }),
    );
    return nested.flat();
  };
  return await walk("/");
};

export const readEncryptionState = async (workspaceId: string): Promise<EncryptionState> => {
  const store = requireEncryptedBackend(workspaceId);
  if (await store.isSealed()) {
    return (await store.canReadSeal()) ? { kind: "sealed" } : { kind: "other-key" };
  }

  const files = await listStoredFiles(workspaceId);
  const kinds = await Promise.all(files.map((file) => store.readStoredKind(file.inode)));
  const count = kinds.filter((kind) => kind === "plain").length;
  return count === 0 ? { kind: "encrypted-only" } : { kind: "plain-files", count };
};

/** Every file of the workspace as a tar archive: each repository's folder, `.git` included. */
export const buildLocalDesignsBackup = async (
  workspaceId: string,
  modifiedSeconds: number,
): Promise<Uint8Array<ArrayBuffer>> => {
  const fs = getWorkspaceFilesystem(workspaceId).promises;
  const files = await listStoredFiles(workspaceId);
  const contents = await Promise.all(files.map((file) => fs.readFile(file.path)));

  const archived = files.map((file, index) => ({
    path: file.path.slice(1),
    content: contents[index] ?? new Uint8Array(),
  }));
  return toTarArchive(archived, modifiedSeconds);
};

/** Another tab's write is ciphertext, so the second try ends. More than that is a fault. */
const MAXIMUM_TRIES = 3;

const writeEncryptedUntilDone = async (
  store: EncryptedBackend,
  inode: number,
  tries = 1,
): Promise<void> => {
  if (await store.writeEncryptedInPlace(inode)) return;
  if (tries >= MAXIMUM_TRIES)
    throw new Error(`File ${inode} kept changing while it was encrypted.`);
  await writeEncryptedUntilDone(store, inode, tries + 1);
};

/** Encrypts every plain file, one at a time so a large store is never all in memory, then seals. */
export const migrateToEncryption = async (
  workspaceId: string,
  backup: SealBackup,
): Promise<void> => {
  const store = requireEncryptedBackend(workspaceId);
  const files = await listStoredFiles(workspaceId);

  await files.reduce(
    (previous, file) => previous.then(() => writeEncryptedUntilDone(store, file.inode)),
    Promise.resolve(),
  );
  await store.writeSeal(backup);
};

/** The repositories of a store that the key this tab holds cannot open. */
export const listUnreadableRepositories = async (workspaceId: string): Promise<string[]> =>
  (await readRepositories(workspaceId))
    .filter(({ isReadable }) => !isReadable)
    .map(({ repository }) => repository.id);

/**
 * Seals the store again, with the key this tab holds. Only for a store with no unreadable file
 * left, because the seal says that each file is encrypted with the key that opens it.
 */
export const writeCurrentKeySeal = async (workspaceId: string): Promise<void> => {
  await requireEncryptedBackend(workspaceId).writeSeal("nothing-to-copy");
};

/**
 * Removes the repositories that the key cannot open, then seals the store with the key. Says how
 * many went. Removal needs no key, because it deletes files and never reads them.
 */
export const removeUnreadableRepositories = async (workspaceId: string): Promise<number> => {
  const unreadable = await listUnreadableRepositories(workspaceId);
  const removals = await Promise.all(unreadable.map((id) => removeRepository(workspaceId, id)));
  unreadable
    .filter((_, index) => removals[index])
    .forEach((id) => {
      removeRecentDesigns(workspaceId, id);
    });
  const removedCount = removals.filter(Boolean).length;

  if (removedCount === unreadable.length) await writeCurrentKeySeal(workspaceId);
  return removedCount;
};
