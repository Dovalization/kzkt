import "client-only";

import FS from "@isomorphic-git/lightning-fs";

import { DurableBackend } from "@/workspace/storage/durable-backend";
import {
  createEncryptedBackend,
  type EncryptedBackend,
} from "@/workspace/storage/encrypted-backend";
import { createFileStore, type FileStore } from "@/workspace/storage/file-store";
import { readWorkspaceKey } from "@/workspace/storage/workspace-key";
import { SHARED_WORKSPACE_ID } from "@/workspace/workspace";

/**
 * The disk a workspace's repositories live on. `client-only` is transitive: it throws under the
 * `react-server` condition, so a server module that reaches this one fails just the same.
 */

/**
 * Whether a read failed because there is nothing at that path. Any other error says nothing about
 * what is there, so a caller must not take it for an empty answer.
 */
export const isMissingPathError = (error: unknown): boolean => {
  const { code } = (error ?? {}) as { code?: string };
  return code === "ENOENT" || code === "ENOTDIR";
};

/** For the `catch` of a read: `empty` where nothing is there, and the error where it failed. */
export const orWhenMissing =
  <T>(empty: T) =>
  (error: unknown): T => {
    if (isMissingPathError(error)) return empty;
    throw error;
  };

/**
 * One filesystem per workspace, and the same one every time.
 *
 * `LightningFS` keys its IndexedDB store on the name, so two instances over one
 * name are two caches of one disk — writes through either are visible to both
 * eventually and not predictably, which is the kind of bug that reproduces once
 * a week. Memoising is not an optimisation here.
 */
const filesystems = new Map<string, FS>();
const encryptedBackends = new Map<string, EncryptedBackend>();

/** The part of LightningFS that keeps the result of opening the files. */
interface OpenedFiles {
  _activate: () => Promise<void>;
  _activationPromise: Promise<void> | null;
}

const createFilesystem = (storeName: string, db: EncryptedBackend | FileStore): FS => {
  const options = { backend: new DurableBackend(), db };
  const filesystem = new FS(storeName, options as FS.Options);

  // It gives a failure to open the files to every later call too, and a second try can work.
  const files: FS.PromisifiedFS & Partial<OpenedFiles> = filesystem.promises;
  const open = files._activate?.bind(files);
  files._activate = async () => {
    try {
      await open?.();
    } catch (error) {
      files._activationPromise = null;
      throw error;
    }
  };
  return filesystem;
};

export const getWorkspaceDatabaseName = (workspaceId: string): string =>
  workspaceId === SHARED_WORKSPACE_ID ? "kzkt-shared" : `kzkt-workspace-${workspaceId}`;

export const getWorkspaceFilesystem = (workspaceId: string): FS => {
  const existing = filesystems.get(workspaceId);
  if (existing !== undefined) return existing;

  const storeName = getWorkspaceDatabaseName(workspaceId);
  if (workspaceId === SHARED_WORKSPACE_ID) {
    const filesystem = createFilesystem(storeName, createFileStore(storeName));
    filesystems.set(workspaceId, filesystem);
    return filesystem;
  }

  const store = createEncryptedBackend(storeName, () => readWorkspaceKey(workspaceId));
  const filesystem = createFilesystem(storeName, store);
  filesystems.set(workspaceId, filesystem);
  encryptedBackends.set(workspaceId, store);
  return filesystem;
};

/** The encrypted store under an account's workspace, or `undefined` for the shared one. */
export const findEncryptedBackend = (workspaceId: string): EncryptedBackend | undefined => {
  getWorkspaceFilesystem(workspaceId);
  return encryptedBackends.get(workspaceId);
};

/**
 * Put the file index on disk now.
 *
 * LightningFS keeps the index in memory and saves it 500 ms after the last
 * write. A page that goes before then keeps the file data and loses the index,
 * so every file written since the last save is gone: a commit's objects, a new
 * repository's refs (A84). Every function in this folder that writes ends with
 * this call.
 */
export const flushWorkspace = (workspaceId: string): Promise<void> =>
  getWorkspaceFilesystem(workspaceId).promises.flush();

/**
 * Whether this origin has the `persistent-storage` permission. A grant is a commitment not to evict
 * under space pressure, and it is not a commitment that the data cannot go. Three answers and not a
 * boolean, because "no" and "could not ask" are different facts.
 */
export type PersistentStorage = "granted" | "denied" | "unavailable";

/**
 * Ask for the permission, and return what this origin ended up with.
 *
 * WebKit also deletes all script-writable storage after seven days of Safari use without interacting
 * with the site. That is a counter and not a pressure, so a granted permission answers the quota case
 * and not that one, and the copy above this must not imply otherwise.
 *
 * `persisted()` first, because `persist()` can show a prompt and there is nothing to prompt about when
 * the answer is already yes.
 */
export const requestPersistentStorage = async (
  storage: Pick<StorageManager, "persist" | "persisted"> | undefined = globalThis.navigator
    ?.storage,
): Promise<PersistentStorage> => {
  if (storage?.persist === undefined || storage.persisted === undefined) return "unavailable";

  try {
    if (await storage.persisted()) return "granted";
    return (await storage.persist()) ? "granted" : "denied";
  } catch {
    // A SecurityError in a sandboxed frame is a browser that cannot answer,
    // which is what `unavailable` means — not a denial to report as one.
    return "unavailable";
  }
};
