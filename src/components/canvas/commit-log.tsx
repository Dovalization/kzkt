"use client";

import { useEffect, useMemo, useState } from "react";

import { diffDesigns } from "kzkt/design/diff";
import { fromDesignDocument } from "kzkt/design/format/document";
import { parseDesignText, tryParseDesignText } from "kzkt/design/format/text";

import { formatErrorRate, formatLatency } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";
import { createSolveCache } from "@/simulation/cache";
import { type Commit, readLog } from "@/workspace/storage/history";
import { readRemoteReachableOids } from "@/workspace/storage/refs";
import { readFileAt } from "@/workspace/storage/working-tree";

import { describeChanges } from "./describe-changes";
import { useRepositoryBinding } from "./design-provider";
import { components, registryVersion } from "./registry";
import { useSolveInput } from "./solution-provider";

import type { Design } from "kzkt/design/design";

/**
 * What this design's repository holds, and what each commit did to the numbers.
 *
 * **The thing that was missing rather than untidy.** A repository-backed design
 * could be committed to, pushed, branched and reverted since Phase 32, and
 * never showed any of it: `workspace/storage/history.ts` has exported `readLog`
 * that whole time with nothing reading it. Phase 37
 *
 * **It reads a LIST, not a repository**, which is why it survives the question
 * ADR-029 leaves open. Every entry is
 * `{ oid, message, author, timestamp }`, and a working copy that stopped being
 * a git repository would produce the same shape.
 *
 * **The sha shown is the REMOTE's, and only where there is one.** A local oid is
 * not the sha that lands — push replays commits and the remote mints its own —
 * and ADR-029 established by experiment that no reachable API can
 * make the two equal: GitHub's JSON normalises away the timezone offset that
 * git hashes, and its wire protocol sends no CORS headers. So a column of local
 * oids was a column of identifiers that are wrong everywhere except here, in
 * front of an audience equipped to notice.
 *
 * **Phase 39.5 made that paragraph obsolete, and the column is the oid again.**
 * The working copy is a clone and a push sends a packfile, so a commit's oid IS
 * the sha the remote holds — the same forty characters on both sides, which is
 * what the pairing table existed to work around. What the column distinguishes
 * now is whether the remote has the commit at all, because a commit that exists
 * in one browser is a different thing from one that is on a server, and that is
 * the distinction a user of this list actually needs.
 *
 * **Solved as well as diffed.** A commit that says "scaled to 6" has already
 * told you what changed; what a user wants next is what it DID, and this is
 * the one surface that can answer both. Solved under TODAY's workload rather
 * than the one in force at the time — the workload is not part of the design
 * (invariant 4) and no commit carries one, so the honest claim is attributable
 * rather than faithful — the claim the edit strip used to make too, before
 * Phase 38.5 removed it.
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
  | { kind: "unreadable"; reason: string };

/**
 * A user wants "3 minutes ago", not a time.
 *
 * Coarse on purpose. A commit list is scanned for order and recency, and a
 * précis to the second reads as data nobody asked for.
 */
const sinceThen = (authoredAtMs: number, nowMs: number): string => {
  const seconds = Math.max(0, Math.round((nowMs - authoredAtMs) / 1000));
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

export function CommitLog() {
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
    { entries: Commit[]; held: Set<string>; readAt: number } | undefined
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
    void readLog(workspaceId, repositoryId)
      .then(async (found) => ({
        found,
        held: await readRemoteReachableOids(workspaceId, repositoryId),
      }))
      .then(({ found, held }) => {
        if (live.mounted) setLog({ entries: found, held, readAt: Date.now() });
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

      const parsed = tryParseDesignText(text);
      setReading(
        parsed.kind === "unreadable"
          ? { kind: "unreadable", reason: parsed.reason }
          : {
              kind: "read",
              design: fromDesignDocument(parsed.document),
              before: toDesign(parentText),
            },
      );
    });
  };

  // One cache per mount: opening a different design must not answer from the
  // last one's history.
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
        const isOnRemote = log.held.has(entry.oid);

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
              <span className="min-w-0 flex-1 truncate text-sm">{toSubject(entry.message)}</span>

              <span className="shrink-0 text-xs text-muted-foreground">{entry.author.name}</span>

              <span className="shrink-0 font-mono text-xs text-muted-foreground">
                {sinceThen(entry.authoredAtMs, log.readAt)}
              </span>

              {/* The sha, which is the remote's sha as well now. Dim until the
                  remote has it, so "only in this browser" reads at a glance. */}
              <span
                className={cn(
                  "w-14 shrink-0 text-right font-mono text-xs",
                  isOnRemote ? "text-muted-foreground-subtle" : "text-warning",
                )}
              >
                {entry.oid.slice(0, 7)}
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
        This version cannot read the file that commit holds: {reading.reason}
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
