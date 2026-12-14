import "client-only";

/**
 * Which branch a design was last open on, per design, in this browser. The URL is the authority and this
 * is the fallback. It is kept in `localStorage` and not in the IndexedDB of the workspace: beside the
 * repository it would look like part of the repository.
 */

/**
 * Namespaced by workspace, because both browser stores already are.
 *
 * Two accounts on one browser never share a working copy, and a remembered
 * branch that crossed between them would point one account's canvas at the
 * other's history.
 */
/**
 * What a remembered branch is filed under — one design, in one browser.
 *
 * One argument rather than three, because three interchangeable strings is a
 * call a transposition survives (CS015): `writeRememberedBranch(repositoryId,
 * workspaceId, …)` compiles and files the branch under a key nothing reads.
 */
export interface BranchKey {
  workspaceId: string;
  repositoryId: string;
  designPath: string;
}

const toBranchStorageKey = ({ workspaceId, repositoryId, designPath }: BranchKey): string =>
  `kzkt.branch.${workspaceId}.${repositoryId}.${designPath}`;

/**
 * Stop remembering, which is how the DEFAULT branch is recorded.
 *
 * Only a non-default branch is ever stored, so a value present here always
 * means "not the default" — which is what lets a caller with no idea what the
 * default IS still build a correct link. `DesignLink` is that caller: it has a
 * repository row, not a `RepositoryHome`, and cannot ask.
 */
export const removeRememberedBranch = (branchKey: BranchKey): void => {
  try {
    localStorage.removeItem(toBranchStorageKey(branchKey));
  } catch {
    return;
  }
};

export const writeRememberedBranch = (branchKey: BranchKey, branch: string): void => {
  /*
   * Swallowed, because a browser can refuse this and none of it is worth a
   * failed action: Safari's private mode throws on write, and a full quota
   * throws too. The cost of losing it is opening on the default branch.
   */
  try {
    localStorage.setItem(toBranchStorageKey(branchKey), branch);
  } catch {
    return;
  }
};

export const readRememberedBranch = (branchKey: BranchKey): string | undefined => {
  try {
    return localStorage.getItem(toBranchStorageKey(branchKey)) ?? undefined;
  } catch {
    return undefined;
  }
};

/**
 * Carry the branch a design was last on to its new path, for a rename.
 *
 * The key holds the design path, so a rename leaves the old key behind. The
 * new key takes exactly what the old one held: a branch when one was stored,
 * and nothing when none was, so a branch remembered for an earlier design of
 * that name does not open this one.
 */
export const moveRememberedBranch = (from: BranchKey, to: BranchKey): void => {
  const branch = readRememberedBranch(from);
  if (branch === undefined) {
    removeRememberedBranch(to);
    return;
  }

  writeRememberedBranch(to, branch);
  removeRememberedBranch(from);
};

/** Forget every branch remembered for this workspace's designs, at sign-out. */
export const clearRememberedBranches = (workspaceId: string): void => {
  const prefix = `kzkt.branch.${workspaceId}.`;
  try {
    Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
      .filter((key): key is string => key?.startsWith(prefix) === true)
      .forEach((key) => {
        localStorage.removeItem(key);
      });
  } catch {
    return;
  }
};
