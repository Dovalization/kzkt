import "client-only";

import FS from "@isomorphic-git/lightning-fs";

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

/** Every workspace gets its own IndexedDB store, so deleting one deletes cleanly. */
const storeNameFor = (workspaceId: string): string => `kzkt-workspace-${workspaceId}`;

export const workspaceFilesystem = (workspaceId: string): FS => {
  const existing = filesystems.get(workspaceId);
  if (existing !== undefined) return existing;

  const filesystem = new FS(storeNameFor(workspaceId));
  filesystems.set(workspaceId, filesystem);
  return filesystem;
};

/**
 * What the browser says about keeping this data.
 *
 * Three answers rather than a boolean, because "no" and "did not ask" are
 * different facts and only one of them is worth telling somebody about.
 * `unsupported` is Safari before 15.2 and every non-secure context.
 */
export type DurableStorage = "persisted" | "refused" | "unsupported";

/**
 * Ask the browser not to evict this origin, and return what it said.
 *
 * **The refusal is the return value, not a swallowed exception.** Under
 * best-effort storage a browser may clear IndexedDB whenever it is short of
 * space, and a workspace with no remote is the case where that loses work
 * outright — so the answer has to reach somebody rather than be logged.
 *
 * `persisted()` first, because `persist()` can show a prompt and there is
 * nothing to prompt about when the answer is already yes.
 *
 * The `StorageManager` arrives as an argument so this is testable without a
 * browser: jsdom implements no part of it, and the interesting cases are the two
 * that need a browser to refuse.
 */
export const requestDurableStorage = async (
  storage: Pick<StorageManager, "persist" | "persisted"> | undefined = globalThis.navigator
    ?.storage,
): Promise<DurableStorage> => {
  if (storage?.persist === undefined || storage.persisted === undefined) return "unsupported";

  try {
    if (await storage.persisted()) return "persisted";
    return (await storage.persist()) ? "persisted" : "refused";
  } catch {
    // A SecurityError in a sandboxed frame is a browser that cannot answer,
    // which is what `unsupported` means — not a refusal to report as one.
    return "unsupported";
  }
};
