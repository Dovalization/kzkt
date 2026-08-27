"use client";

import { useEffect, useMemo, useState } from "react";

import { diffDesigns } from "kzkt/design/diff";
import { fromDesignDocument } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { createSolveCache } from "kzkt/simulation/cache";

import { formatErrorRate, formatLatency } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";
import { type Commit, commits as readCommits } from "@/workspace/storage/history";
import { readPushedShas, SNAPSHOT_AUTHOR_EMAIL } from "@/workspace/storage/working-copy";
import { readFileAt } from "@/workspace/storage/working-tree";

import { describeChanges } from "./design-diff";
import { useRepositoryBinding } from "./design-provider";
import { components, registryVersion } from "./registry";
import { useSolveInput } from "./solution-provider";

import type { Design } from "kzkt/design/design";

/**
 * What this design's repository holds, and what each commit did to the numbers.
 *
 * **The thing that was missing rather than untidy.** A repository-backed design
 * could be committed to, pushed, branched and reverted since Phase 32, and
 * never showed any of it: `workspace/storage/history.ts` has exported `commits`
 * that whole time with nothing reading it. `docs/MILESTONE-37.md`
 *
 * **It reads a LIST, not a repository**, which is why it survives the question
 * `docs/BROWSER-GIT.md` leaves open. Every entry is
 * `{ oid, message, author, timestamp }`, and a working copy that stopped being
 * a git repository would produce the same shape.
 *
 * **The sha shown is the REMOTE's, and only where there is one.** A local oid is
 * not the sha that lands — push replays commits and the remote mints its own —
 * and `docs/BROWSER-GIT.md` established by experiment that no reachable API can
 * make the two equal: GitHub's JSON normalises away the timezone offset that
 * git hashes, and its wire protocol sends no CORS headers. So a column of local
 * oids was a column of identifiers that are wrong everywhere except here, in
 * front of an audience equipped to notice.
 *
 * What replaces it is the pairing the provider answers a push with, which was
 * being computed and discarded. A pushed commit names the sha GitHub actually
 * has; an unpushed one names nothing, because it has not got one yet.
 *
 * **Solved as well as diffed.** A commit that says "scaled to 6" has already
 * told you what changed; what a reader wants next is what it DID, and this is
 * the one surface that can answer both. Solved under TODAY's workload rather
 * than the one in force at the time — the workload is not part of the design
 * (invariant 4) and no commit carries one, so the honest claim is attributable
 * rather than faithful, which is the claim `history-timeline.tsx` already makes
 * for the same reason.
 */

/**
 * A commit, and the design it produced — parsed once when it is selected.
 *
 * **Three arms, because two of them are real and were found in a browser.** A
 * repository holds many designs, so a commit can predate the one being read: the
 * blob is simply not there, and the first version of this returned silently and
 * sat on "Reading it…" for ever. And a commit this version cannot parse is a
 * different fact from one that holds nothing.
 */
type Reading =
  | { kind: "read"; design: Design; before: Design | undefined }
  /** This design is not in that commit — it was added later, or removed. */
  | { kind: "absent" }
  /** It is there and this version cannot read it. */
  | { kind: "unreadable" };

/**
 * Git's own timestamp is seconds; a reader wants "3 minutes ago".
 *
 * Coarse on purpose. A commit list is scanned for order and recency, and a
 * précis to the second reads as data nobody asked for.
 */
const sinceThen = (timestamp: number, now: number): string => {
  const seconds = Math.max(0, Math.round(now / 1000 - timestamp));
  if (seconds < 60) return "just now";

  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${String(minutes)}m ago`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${String(hours)}h ago`;

  return `${String(Math.round(hours / 24))}d ago`;
};

/** The subject line, which is all a row has width for. */
const toSubject = (message: string): string => message.split("\n")[0] ?? message;

interface CommitReadingProps {
  reading: Reading | undefined;
  solved:
    | {
        after: { p99: number; errorRate: number };
        before: { p99: number; errorRate: number } | undefined;
      }
    | undefined;
}

interface ReadingProps {
  label: string;
  after: string;
  before: string | undefined;
  hasMoved: boolean;
}

export function CommitsPanel() {
  const repository = useRepositoryBinding();
  const { workload, trafficFactor } = useSolveInput();
  /*
   * The log and the moment it was read, together.
   *
   * "3 minutes ago" needs a now, and `Date.now()` during render is impure — a
   * re-render for an unrelated reason would silently restate every age. Stamped
   * once where the log is fetched, so the ages are as of a read rather than as
   * of a paint, which is also the honest reading of them.
   */
  const [log, setLog] = useState<
    { entries: Commit[]; pushed: Map<string, string>; readAt: number } | undefined
  >(undefined);
  const [selected, setSelected] = useState<string | undefined>(undefined);
  const [reading, setReading] = useState<Reading | undefined>(undefined);

  const home = repository?.home;
  const workspaceId = home?.workspaceId;
  const repositoryId = home?.repositoryId;
  const designPath = home?.designPath;

  /*
   * Re-read when the head MOVES, not on a timer and not on state.
   *
   * `state` was the first attempt and it does not work: a repository opens
   * `saved` and stays `saved` while its working copy is created, so a panel
   * keyed on it read an empty log once and never looked again. `head` is the
   * commit HEAD points at, published by `refresh` for this — and nothing but a
   * commit here can move it, since a repository in this browser has no other
   * writer.
   */
  const head = repository?.snapshot.head;

  useEffect(() => {
    if (workspaceId === undefined || repositoryId === undefined) return;

    const live = { mounted: true };
    void readCommits(workspaceId, repositoryId)
      .then(async (found) => ({
        found,
        pushed: await readPushedShas(
          workspaceId,
          repositoryId,
          found.map((entry) => entry.oid),
        ),
      }))
      .then(({ found, pushed }) => {
        if (live.mounted) setLog({ entries: found, pushed, readAt: Date.now() });
      });

    return () => {
      live.mounted = false;
    };
  }, [workspaceId, repositoryId, head]);

  /*
   * The parent is the next entry in the log, which is sound because nothing
   * here makes a merge: `commit()` writes onto HEAD and `replayCommits` builds
   * a line on the remote. A merge would need `commit.parent` rather than a
   * position, and there is nowhere in this app to make one.
   */
  const toParent = (oid: string): string | undefined => {
    const index = log?.entries.findIndex((entry) => entry.oid === oid) ?? -1;
    return index === -1 ? undefined : log?.entries[index + 1]?.oid;
  };

  const select = (oid: string) => {
    if (workspaceId === undefined || repositoryId === undefined || designPath === undefined) return;
    if (oid === selected) {
      setSelected(undefined);
      setReading(undefined);
      return;
    }

    setSelected(oid);
    setReading(undefined);

    const parent = toParent(oid);
    void Promise.all([
      readFileAt(workspaceId, repositoryId, oid, designPath),
      parent === undefined
        ? Promise.resolve(undefined)
        : readFileAt(workspaceId, repositoryId, parent, designPath),
    ]).then(([text, parentText]) => {
      if (text === undefined) {
        setReading({ kind: "absent" });
        return;
      }

      const parsed = toDesign(text);
      setReading(
        parsed === undefined
          ? { kind: "unreadable" }
          : { kind: "read", design: parsed, before: toDesign(parentText) },
      );
    });
  };

  // One cache per mount, matching `history-timeline.tsx`: opening a different
  // design must not answer from the last one's history.
  const [cache] = useState(() => createSolveCache(components));

  /*
   * `solve()` is memoised by input, so selecting a commit a second time costs
   * nothing and no cache of our own is wanted — which answers the phase's own
   * open question about caching across selections.
   */
  const solved = useMemo(() => {
    if (reading?.kind !== "read") return undefined;

    // Spread rather than assigned, because `exactOptionalPropertyTypes` makes an
    // explicit `undefined` different from an absent key — and absent is what
    // restores `solve`'s own default of 1.
    const at = (design: Design) =>
      cache.solve({
        design,
        workload,
        registryVersion,
        ...(trafficFactor === undefined ? {} : { trafficFactor }),
      }).system;

    return { after: at(reading.design), before: reading.before && at(reading.before) };
  }, [reading, workload, trafficFactor, cache]);

  if (!repository) return null;

  if (log === undefined) {
    return (
      <p className="px-4 py-6 text-sm leading-relaxed text-muted-foreground">Reading the log…</p>
    );
  }

  if (log.entries.length === 0) {
    return (
      <p className="px-4 py-6 text-sm leading-relaxed text-muted-foreground">
        Nothing committed yet. Committing is what makes an edit part of this design&rsquo;s history
        — until then it is a change in the working tree.
      </p>
    );
  }

  return (
    <ul className="flex flex-col overflow-y-auto">
      {log.entries.map((entry) => {
        const isBase = isBaseCommit(entry);
        const remoteSha = log.pushed.get(entry.oid);

        return (
          <li key={entry.oid} className="flex flex-col border-b border-border last:border-b-0">
            <button
              type="button"
              onClick={() => {
                select(entry.oid);
              }}
              aria-expanded={entry.oid === selected}
              className="flex items-baseline gap-3 px-3 py-2 text-left transition-colors hover:bg-accent/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span
                className={cn(
                  "min-w-0 flex-1 truncate text-sm",
                  isBase && "text-muted-foreground italic",
                )}
              >
                {isBase ? "Opened from the repository" : toSubject(entry.message)}
              </span>

              {/* No author on the base row: nobody wrote it. Naming one would
                  attribute a commit to somebody who did not make it, which is
                  the rule `SNAPSHOT_AUTHOR` exists to keep. */}
              {!isBase && (
                <span className="shrink-0 text-xs text-muted-foreground">{entry.author.name}</span>
              )}

              <span className="shrink-0 font-mono text-xs text-muted-foreground">
                {sinceThen(entry.timestamp, log.readAt)}
              </span>

              {/* The remote's sha, or nothing. Never the local oid — see the
                  note at the top of this file. */}
              <span className="w-14 shrink-0 text-right font-mono text-xs text-muted-foreground-subtle">
                {remoteSha === undefined ? "" : remoteSha.slice(0, 7)}
              </span>
            </button>

            {entry.oid === selected && (
              <div className="px-3 pb-3">
                <CommitReading reading={reading} solved={solved} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The one commit nobody wrote.
 *
 * `openWorkingCopy` writes a snapshot of what the remote held as the root of
 * local history, because there is no way to obtain the remote's real objects
 * — `docs/BROWSER-GIT.md` has the four checks that establish it. Listing it as
 * a commit by `kzkt` puts something in a person's history that they did not do,
 * and the message body already apologises for it in prose nobody reads.
 *
 * Identified by author rather than by position: a repository with NO remote has
 * a real first commit at the same place, and that one is somebody's work.
 */
const isBaseCommit = (commit: Commit): boolean => commit.author.email === SNAPSHOT_AUTHOR_EMAIL;

/** The file a commit holds, as a design — or nothing when it cannot be read. */
const toDesign = (text: string | undefined): Design | undefined => {
  if (text === undefined) return undefined;
  try {
    return fromDesignDocument(parseDesignText(text).document);
  } catch {
    // A commit this version cannot parse is not a commit to draw conclusions
    // from. The row still lists — what happened is true whether or not we can
    // read what it produced.
    return undefined;
  }
};

/**
 * What one commit changed, and what that did.
 *
 * **A commit with nothing before it shows its numbers and no delta**, which is
 * this phase's other open question answered: a repository's first commit is not
 * a change to anything, and rendering the whole design as additions is noise
 * that buries the one thing worth saying — where the numbers started.
 */
function CommitReading({ reading, solved }: CommitReadingProps) {
  if (reading?.kind === "absent") {
    return (
      <p className="py-2 text-sm leading-relaxed text-muted-foreground">
        This design is not in that commit. A repository holds many designs, and this one was added
        after it.
      </p>
    );
  }

  if (reading?.kind === "unreadable") {
    return (
      <p className="py-2 text-sm leading-relaxed text-muted-foreground">
        This version cannot read the file that commit holds.
      </p>
    );
  }

  if (!reading || !solved) {
    return <p className="py-2 text-sm leading-relaxed text-muted-foreground">Reading it…</p>;
  }

  const changes = reading.before
    ? describeChanges(
        diffDesigns(reading.before, reading.design),
        reading.before,
        reading.design,
        components,
      )
    : [];

  return (
    <div className="flex flex-col gap-2 border-l border-border pl-3">
      {reading.before === undefined ? (
        <p className="text-sm leading-relaxed text-muted-foreground">
          Nothing before it — this is where this design&rsquo;s history starts here.
        </p>
      ) : changes.length === 0 ? (
        <p className="text-sm leading-relaxed text-muted-foreground">
          No change to the design itself.
        </p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {changes.map((line) => (
            <li key={line} className="text-sm leading-relaxed">
              {line}
            </li>
          ))}
        </ul>
      )}

      <p className="flex gap-4 font-mono text-xs">
        <Reading
          label="p99"
          after={formatLatency(solved.after.p99)}
          before={solved.before && formatLatency(solved.before.p99)}
          hasMoved={solved.before !== undefined && solved.before.p99 !== solved.after.p99}
        />
        <Reading
          label="errors"
          after={formatErrorRate(solved.after.errorRate)}
          before={solved.before && formatErrorRate(solved.before.errorRate)}
          hasMoved={
            solved.before !== undefined && solved.before.errorRate !== solved.after.errorRate
          }
        />
      </p>
    </div>
  );
}

/** One number, and where it came from when it hasMoved. */
function Reading({ label, after, before, hasMoved }: ReadingProps) {
  return (
    <span className="flex gap-1.5">
      <span className="text-muted-foreground">{label}</span>
      {hasMoved && before !== undefined && (
        <>
          <span className="text-muted-foreground-subtle line-through">{before}</span>
          <span aria-hidden className="text-muted-foreground-subtle">
            →
          </span>
        </>
      )}
      <span className={cn(hasMoved && "text-foreground")}>{after}</span>
    </span>
  );
}
