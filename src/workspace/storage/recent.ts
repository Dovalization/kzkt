import "client-only";

/**
 * Which designs were opened last, in this browser.
 *
 * **The same category as `last-branch.ts`, and it stands or falls on the same
 * test.** This is a list of POINTERS — a repository id and a design's name —
 * where the repository and the design live in the working copy and the remote.
 * Clearing it loses an ordering and nothing else: every repository is still on
 * the page below, reachable by the name it has always had. Invariant 12's own
 * question settles it, since every route is gated and a list of names on its own
 * draws nothing.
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
  at: number;
}

/** A repository, and the designs most recently opened in it. */
export interface RecentRepository {
  repositoryId: string;
  designs: string[];
}

const key = (workspaceId: string): string => `kzkt.recent.${workspaceId}`;

/**
 * How many opens are kept.
 *
 * Bounded because this is written on every design open and never compacted
 * otherwise — an unbounded array in `localStorage` is a slow leak with a quota
 * at the end of it. Forty is far more than the handful a page shows, so the
 * ordering survives visiting a lot of designs in one sitting.
 */
const KEPT = 40;

const read = (workspaceId: string): Opened[] => {
  try {
    const raw = localStorage.getItem(key(workspaceId));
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
        typeof (entry as Opened).at === "number",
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
export const rememberOpen = (
  workspaceId: string,
  repositoryId: string,
  design: string,
  at: number,
): void => {
  const without = read(workspaceId).filter(
    (entry) => !(entry.repositoryId === repositoryId && entry.design === design),
  );

  try {
    localStorage.setItem(
      key(workspaceId),
      JSON.stringify([{ repositoryId, design, at }, ...without].slice(0, KEPT)),
    );
  } catch {
    // Swallowed, the way the branch memory swallows: Safari's private mode
    // throws on write and a full quota throws too, and the cost of losing this
    // is a section that shows nothing.
    return;
  }
};

/**
 * The repositories most recently opened in, newest first, with their designs.
 *
 * **Grouped by repository rather than listed flat**, because a design is only
 * ever reached through the repository holding it — a flat list would name the
 * same repository three times and say nothing about where anything lives.
 *
 * Each repository's designs keep their own recency, so the one you were last in
 * reads first there too.
 */
export const recallRecent = (workspaceId: string, repositories: number): RecentRepository[] => {
  const grouped = new Map<string, string[]>();

  for (const entry of [...read(workspaceId)].sort((a, b) => b.at - a.at)) {
    const designs = grouped.get(entry.repositoryId) ?? [];
    if (!designs.includes(entry.design))
      grouped.set(entry.repositoryId, [...designs, entry.design]);
  }

  return [...grouped]
    .slice(0, repositories)
    .map(([repositoryId, designs]) => ({ repositoryId, designs }));
};

/** Drop a repository's opens — for one that has left this browser. */
export const forgetRecent = (workspaceId: string, repositoryId: string): void => {
  try {
    localStorage.setItem(
      key(workspaceId),
      JSON.stringify(read(workspaceId).filter((entry) => entry.repositoryId !== repositoryId)),
    );
  } catch {
    return;
  }
};
