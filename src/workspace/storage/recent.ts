import "client-only";

/**
 * Which designs were opened last, in this browser.
 *
 * **The same category as `last-branch.ts`, and it stands or falls on the same
 * test.** This is a list of POINTERS — a repository id and a design's name —
 * where the repository and the design live in the working copy and the remote.
 * Clearing it loses an ordering and nothing else: every repository is still on
 * the page below, reachable by the name it has always had.
 *
 * **The names are not encrypted, so an account's list goes at sign-out.** A visitor
 * needs no account to use this browser (ADR-047), so a signed-out reader of the
 * profile could otherwise list the names of the designs in "My local designs".
 * `announceSignOut` clears this and the remembered branches.
 *
 * `localStorage` rather than the workspace's IndexedDB for the reason the branch
 * memory gives: putting it beside the repository would make it look like part of
 * the repository, and a reader would have to ask whether it is committed.
 *
 * **Namespaced by workspace**, because both browser stores already are. Two
 * accounts on one browser never share a working copy, and a shared history would
 * put one account's designs on the other's page.
 */

/** One open, as it happened. */
interface Opened {
  repositoryId: string;
  /** The design's name — its path without the extension. §3 */
  design: string;
  openedAtMs: number;
}

/** A design, where it lives, and when it was last opened. */
export interface RecentDesign {
  repositoryId: string;
  /** The design's name — its path without the extension. §3 */
  design: string;
  openedAtMs: number;
}

const toRecentStorageKey = (workspaceId: string): string => `kzkt.recent.${workspaceId}`;

/**
 * How many opens are kept.
 *
 * Bounded because this is written on every design open and never compacted
 * otherwise — an unbounded array in `localStorage` is a slow leak with a quota
 * at the end of it. Forty is far more than the handful a page shows, so the
 * ordering survives visiting a lot of designs in one sitting.
 */
const MAX_RECENT_DESIGNS = 40;

const read = (workspaceId: string): Opened[] => {
  try {
    const raw = localStorage.getItem(toRecentStorageKey(workspaceId));
    if (raw === null) return [];

    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    // Hand-checked rather than Zod-parsed: this module is on the board's path
    // and the schema is three fields. Anything malformed is dropped, which is
    // the same answer a parse failure would give.
    return parsed.filter(
      (entry): entry is Opened =>
        typeof entry === "object" &&
        entry !== null &&
        typeof (entry as Opened).repositoryId === "string" &&
        typeof (entry as Opened).design === "string" &&
        typeof (entry as Opened).openedAtMs === "number",
    );
  } catch {
    return [];
  }
};

/**
 * Record that a design was opened, now.
 *
 * The timestamp comes from the caller rather than from `Date.now()` here, so a
 * test can say when without a clock — and so nothing in this module is impure.
 */
export const writeRecentDesign = (
  workspaceId: string,
  repositoryId: string,
  design: string,
  openedAtMs: number,
): void => {
  const without = read(workspaceId).filter(
    (entry) => !(entry.repositoryId === repositoryId && entry.design === design),
  );

  try {
    localStorage.setItem(
      toRecentStorageKey(workspaceId),
      JSON.stringify(
        [{ repositoryId, design, openedAtMs }, ...without].slice(0, MAX_RECENT_DESIGNS),
      ),
    );
  } catch {
    // Swallowed, the way the branch memory swallows: Safari's private mode
    // throws on write and a full quota throws too, and the cost of losing this
    // is a section that shows nothing.
    return;
  }
};

/**
 * The designs most recently opened, newest first.
 *
 * **Designs rather than the repositories holding them.** Grouping by repository
 * was the first shape and it answered the wrong question: this section exists to
 * get somebody back to what they were working ON, and a repository is where a
 * design happens to be kept. It also made the section a reordering of the list
 * below it, which is a duplicate rather than a shortcut.
 *
 * The repository comes back with each one, because a design's name is not
 * unique across repositories and a row that did not say where it lived would be
 * ambiguous the first time two of them shared a name.
 */
export const readRecentDesigns = (workspaceId: string, maxCount: number): RecentDesign[] =>
  [...read(workspaceId)]
    .sort((a, b) => b.openedAtMs - a.openedAtMs)
    .slice(0, maxCount)
    .map(({ repositoryId, design, openedAtMs }) => ({ repositoryId, design, openedAtMs }));

/** Drop a repository's opens — for one that has left this browser. */
export const removeRecentDesigns = (workspaceId: string, repositoryId: string): void => {
  try {
    localStorage.setItem(
      toRecentStorageKey(workspaceId),
      JSON.stringify(read(workspaceId).filter((entry) => entry.repositoryId !== repositoryId)),
    );
  } catch {
    return;
  }
};

/** A design's old name and its new one. §3 */
export interface DesignRename {
  from: string;
  to: string;
}

/**
 * Carry a design's opens to its new name, for a rename.
 *
 * An open recorded under the new name before is dropped: it was a different
 * design, and two rows under one name would be one design twice.
 */
export const renameRecent = (
  workspaceId: string,
  repositoryId: string,
  { from, to }: DesignRename,
): void => {
  const isOpenOf = (entry: Opened, design: string): boolean =>
    entry.repositoryId === repositoryId && entry.design === design;
  const renamed = read(workspaceId)
    .filter((entry) => !isOpenOf(entry, to))
    .map((entry) => (isOpenOf(entry, from) ? { ...entry, design: to } : entry));

  try {
    localStorage.setItem(toRecentStorageKey(workspaceId), JSON.stringify(renamed));
  } catch {
    return;
  }
};

/** Forget every design this workspace opened, at sign-out. */
export const clearRecentDesigns = (workspaceId: string): void => {
  try {
    localStorage.removeItem(toRecentStorageKey(workspaceId));
  } catch {
    return;
  }
};
