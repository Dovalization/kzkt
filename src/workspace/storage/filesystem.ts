import "client-only";

import FS from "@isomorphic-git/lightning-fs";

import {
  createEncryptedBackend,
  type EncryptedBackend,
} from "@/workspace/storage/encrypted-backend";
import { readWorkspaceKey } from "@/workspace/storage/workspace-key";
import { SHARED_WORKSPACE_ID } from "@/workspace/workspace";

/**
 * The disk a workspace's repositories live on.
 *
 * `LightningFS` is a POSIX-shaped filesystem over IndexedDB, which is what makes
 * a real repository possible here: `isomorphic-git` writes objects, refs and an
 * index the way it would on any disk, and nothing above it has to know the
 * bottom is a browser.
 *
 * **Browser-only, and marked rather than merely true.** IndexedDB does not exist
 * on the server, so importing this from a Server Component is a crash at request
 * time. `client-only` makes it a build error instead — the mirror of the
 * `server-only` marker every module under `git-provider/storage/` carries, and
 * the same argument: the boundary should fail where somebody can see it.
 *
 * **The marker is HERE and nowhere else in this folder**, because it is
 * transitive: `client-only` throws under the `react-server` condition, so any
 * server module that reaches this one through `working-tree`, `history`,
 * `branches`, `bundle` or `working-copy` fails just the same. Repeating it on
 * each of them would be five copies of a guard one import already provides.
 */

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

/**
 * Every workspace gets its own IndexedDB store, so deleting one deletes cleanly. An account's
 * store is encrypted, and the store this browser shares is not (ADR-047).
 */
export const getWorkspaceDatabaseName = (workspaceId: string): string =>
  workspaceId === SHARED_WORKSPACE_ID ? "kzkt-shared" : `kzkt-workspace-${workspaceId}`;

export const getWorkspaceFilesystem = (workspaceId: string): FS => {
  const existing = filesystems.get(workspaceId);
  if (existing !== undefined) return existing;

  const storeName = getWorkspaceDatabaseName(workspaceId);
  if (workspaceId === SHARED_WORKSPACE_ID) {
    const filesystem = new FS(storeName);
    filesystems.set(workspaceId, filesystem);
    return filesystem;
  }

  const store = createEncryptedBackend(storeName, () => readWorkspaceKey(workspaceId));
  const filesystem = new FS(storeName, { db: store });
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
 * Whether this origin has the `persistent-storage` permission.
 *
 * **A permission, in the Storage Standard's own terms**: `persist()` "requests
 * permission to use the `persistent-storage` powerful feature", the same
 * machinery geolocation uses, and granting it moves this origin's storage
 * bucket from mode `"best-effort"` to `"persistent"`. Naming it after the
 * permission rather than after durability is what keeps the promise honest —
 * a granted permission is a commitment not to evict under space pressure, and
 * it is not a commitment that the data cannot go.
 *
 * Three answers rather than a boolean, because "no" and "could not ask" are
 * different facts. `unavailable` is Safari before 15.2, every non-secure
 * context, and a sandboxed frame that raises rather than answering.
 */
export type PersistentStorage = "granted" | "denied" | "unavailable";

/**
 * Ask for the permission, and return what this origin ended up with.
 *
 * **The denial is the return value, not a swallowed exception.** Without the
 * permission the bucket stays `"best-effort"` and a workspace with no remote is
 * the case where eviction loses work outright — so the answer has to reach
 * somebody rather than be logged.
 *
 * **Eviction is not only about space, and the permission does not cover the
 * other half.** A bucket is cleared "in its entirety" (Storage Standard), never
 * in part — but WebKit also deletes all script-writable storage after seven days
 * of Safari use without interacting with the site, which is a counter rather
 * than a pressure, and `unavailable` is exactly the browser that runs it. So a
 * granted permission answers the quota case and not the ITP one, and the copy
 * above this must not imply otherwise.
 *
 * `persisted()` first, because `persist()` can show a prompt and there is
 * nothing to prompt about when the answer is already yes.
 *
 * The `StorageManager` arrives as an argument so this is testable without a
 * browser: jsdom implements no part of it, and the interesting cases are the two
 * that need a browser to say no.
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
