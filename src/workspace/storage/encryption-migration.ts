import { findEncryptedBackend, getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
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
  { kind: "sealed" } | { kind: "encrypted-only" } | { kind: "plain-files"; count: number };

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
  if (await store.isSealed()) return { kind: "sealed" };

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
