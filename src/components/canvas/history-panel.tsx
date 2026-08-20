"use client";

import { useState, useTransition } from "react";

import { History, RotateCcw, Undo2 } from "lucide-react";

import { designHistoryPage, revertCommandFor } from "@/app/designs/actions";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { initialsFrom } from "@/shared/lib/initials";

import { useDesignStore } from "./design-provider";

import type { HistoryEntryRecord } from "@/storage/design/history";

/**
 * What happened to this document, and who did it.
 *
 * **Not the timeline strip, deliberately** (`docs/MILESTONE-16.md` step 0).
 * That strip is twenty-four bars about numbers moving, for comparing the design
 * against a point — it answers "did this help". This answers "what happened
 * here, and can we go back", which is a different question at a different
 * scale: hundreds of entries, scanned rather than swept, with a name and a time
 * on each. Google Docs draws the same split for the same reason.
 *
 * A Dialog rather than a Popover, on `share-panel.tsx`'s reasoning rather than
 * `traffic-control.tsx`'s: a popover is for a control you adjust *while
 * watching the board react*, and reading a record is the opposite — a focused
 * errand that says nothing about the canvas while you are in it. This is not
 * the modal `CLAUDE.md` rules out; that ban is on node properties, for exactly
 * the "watch what it does to everything else" reason that keeps the other two
 * as popovers.
 *
 * **Authorship may be absent, and that is two different facts deliberately not
 * distinguished** — a viewer is not served names at all (they are dropped in
 * the query, not hidden here), and an author whose account is gone leaves a row
 * with nobody on it. Both render the same way, because the panel has no honest
 * way to tell them apart and inventing one would be worse than the ambiguity.
 */

/** How many entries a page asks for. The panel loads more on demand. */
const PAGE_SIZE = 50;

interface HistoryPanelProps {
  designId: string;
  /**
   * The window the page already fetched, so opening the panel shows something
   * immediately rather than a spinner over data the server has already sent.
   * Newest first, matching what `designHistoryPage` returns.
   */
  initialEntries: HistoryEntryRecord[];
  /**
   * The owner, and only the owner. `revertCommandFor` refuses everyone else
   * regardless — this is what stops an editor being shown a control that would
   * only tell them no.
   */
  canRevert: boolean;
  /** Whose name to leave out of "includes work by …" — see `othersIn`. */
  currentUserId: string;
}

interface EntryRowProps {
  entry: HistoryEntryRecord;
  /** Absent on the newest entry: the document is already there. */
  onRevert?: (() => void) | undefined;
}

interface RevertConfirmationProps {
  target: HistoryEntryRecord;
  /** Everything that would be undone — the entries newer than `target`. */
  undoing: HistoryEntryRecord[];
  currentUserId: string;
  isPending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Absolute, not "2 minutes ago".
 *
 * A relative stamp needs a clock to render against, and a clock in a component
 * is either wrong within a minute or a re-render every second. The question
 * this panel answers is "can we go back to Tuesday", which wants a date more
 * than it wants a freshness reading — and `Intl` gets the viewer's locale and
 * timezone right without a dependency.
 */
const stampFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * Whose work a revert would reach, **other than the person pressing it**.
 *
 * Named rather than counted, because "and 3 changes by other people" is exactly
 * the sentence someone clicks past; a name is the thing that makes them wonder
 * whether to say something first. Which is also why the reverter is excluded —
 * seeing your own name in that list is noise, and it dilutes the one fact the
 * line exists to carry.
 *
 * The names come from entries the panel already holds: every entry between the
 * target and the tip is loaded, since pages run backwards from the tip.
 */
const othersIn = (entries: HistoryEntryRecord[], exceptUserId: string): string[] => [
  ...new Set(
    entries
      .filter((entry) => entry.author !== null && entry.author.userId !== exceptUserId)
      .map((entry) => entry.author?.name ?? entry.author?.email ?? null)
      .filter((name): name is string => name !== null),
  ),
];

export function HistoryPanel({
  designId,
  initialEntries,
  canRevert,
  currentUserId,
}: HistoryPanelProps) {
  const store = useDesignStore();
  const [entries, setEntries] = useState(initialEntries);
  // Whether the last page came back full. A short page means the log ended,
  // which is cheaper than counting rows to find out.
  const [hasMore, setHasMore] = useState(initialEntries.length >= PAGE_SIZE);
  const [confirming, setConfirming] = useState<HistoryEntryRecord | null>(null);
  const [isPending, startTransition] = useTransition();

  const refresh = () => {
    startTransition(async () => {
      const result = await designHistoryPage(designId);
      if (!result.success) {
        toast.add({ title: "Could not load history", description: result.message, type: "error" });
        return;
      }
      setEntries(result.data);
      setHasMore(result.data.length >= PAGE_SIZE);
    });
  };

  const loadOlder = () => {
    const oldest = entries.at(-1)?.logPosition;
    if (oldest === undefined) return;

    startTransition(async () => {
      const result = await designHistoryPage(designId, oldest);
      if (!result.success) {
        toast.add({ title: "Could not load more history", type: "error" });
        return;
      }

      setEntries((current) => [...current, ...result.data]);
      setHasMore(result.data.length >= PAGE_SIZE);
    });
  };

  const revert = (target: HistoryEntryRecord) => {
    startTransition(async () => {
      const result = await revertCommandFor(designId, target.logPosition);
      if (!result.success) {
        toast.add({ title: "Could not revert", description: result.message, type: "error" });
        return;
      }

      // Dispatched like any other command, which is what puts the revert in
      // the log as its own entry and sends it through the save path that
      // already exists. Nothing here writes.
      store.getState().dispatch(result.data.command, result.data.label);
      setConfirming(null);
      toast.add({ title: result.data.label, type: "success" });
    });
  };

  const onOpenChange = (open: boolean) => {
    // Re-read on every open rather than only on mount: a revert dispatched a
    // moment ago is in the log by now, and so is anything a co-editor did while
    // this panel sat closed.
    if (open) refresh();
    else setConfirming(null);
  };

  const newest = entries[0]?.logPosition;

  return (
    <Dialog onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <History aria-hidden data-icon="inline-start" />
        History
      </DialogTrigger>

      <DialogContent className="sm:max-w-lg">
        {confirming === null ? (
          <>
            <DialogHeader>
              <DialogTitle>History</DialogTitle>
              <DialogDescription>
                Every change to this design, newest first. Undo is your own; this is the
                document&rsquo;s.
              </DialogDescription>
            </DialogHeader>

            {entries.length === 0 ? (
              <p className="py-6 text-sm leading-relaxed text-muted-foreground">
                Nothing yet. Every edit from here on gets a line, with who made it and when.
              </p>
            ) : (
              <ul className="-mx-2 flex max-h-96 flex-col overflow-y-auto">
                {entries.map((entry) => (
                  <EntryRow
                    key={entry.logPosition}
                    entry={entry}
                    onRevert={
                      canRevert && entry.logPosition !== newest
                        ? () => {
                            setConfirming(entry);
                          }
                        : undefined
                    }
                  />
                ))}
              </ul>
            )}

            {hasMore && (
              <Button
                variant="outline"
                size="sm"
                isPending={isPending}
                pendingLabel="Loading…"
                onClick={loadOlder}
              >
                Load older
              </Button>
            )}
          </>
        ) : (
          <RevertConfirmation
            target={confirming}
            undoing={entries.filter((entry) => entry.logPosition > confirming.logPosition)}
            currentUserId={currentUserId}
            isPending={isPending}
            onCancel={() => {
              setConfirming(null);
            }}
            onConfirm={() => {
              revert(confirming);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The confirmation, in the panel rather than a second dialog stacked on it.
 *
 * It needs more room than a row has — what is being undone, how much of it, and
 * whose — and a dialog on a dialog buys nothing here except two things to
 * dismiss.
 */
function RevertConfirmation({
  target,
  undoing,
  currentUserId,
  isPending,
  onCancel,
  onConfirm,
}: RevertConfirmationProps) {
  const others = othersIn(undoing, currentUserId);
  const count = undoing.length;

  return (
    <>
      <DialogHeader>
        <DialogTitle>Revert to “{target.label}”?</DialogTitle>
        <DialogDescription>
          {`This undoes the ${count.toString()} ${count === 1 ? "change" : "changes"} made since ${stampFormat.format(target.createdAt)}.`}
        </DialogDescription>
      </DialogHeader>

      {others.length > 0 && (
        // Named, not counted. "Some of these are other people's" is the line
        // someone clicks past; "Bob Mercer" is the one that makes them stop and
        // think about whether to say something first.
        <p className="text-sm text-foreground">
          {`Includes work by ${new Intl.ListFormat(undefined, { style: "long", type: "conjunction" }).format(others)}.`}
        </p>
      )}

      <p className="text-sm text-muted-foreground">
        The revert becomes an entry of its own, so it can be reverted too — nothing is deleted from
        the history.
      </p>

      <DialogFooter className="sm:justify-between">
        <Button variant="outline" disabled={isPending} onClick={onCancel}>
          Cancel
        </Button>
        <Button
          variant="destructive"
          isPending={isPending}
          pendingLabel="Reverting…"
          onClick={onConfirm}
        >
          <Undo2 aria-hidden data-icon="inline-start" />
          Revert
        </Button>
      </DialogFooter>
    </>
  );
}

function EntryRow({ entry, onRevert }: EntryRowProps) {
  const displayName = entry.author?.name ?? entry.author?.email ?? null;

  return (
    <li className="group flex items-center gap-2.5 rounded-md px-3 py-1.5 transition-colors hover:bg-accent/40">
      {/* A reversal gets the mark rather than a differently-worded label: the
          label already says "undid scaled to 4", and repeating that in an icon
          AND in words would be the same fact twice. This is for scanning — it
          is what lets you see at a glance that a run of entries was somebody
          pressing Ctrl+Z rather than making changes. */}
      <span className="flex size-6 shrink-0 items-center justify-center">
        {entry.undoesLogPosition !== null ? (
          <RotateCcw aria-hidden className="size-3.5 text-muted-foreground" />
        ) : (
          /* Nothing at all when there is no author, rather than `initialsFrom`'s
             "?" placeholder. A viewer is served no authorship, so every row
             would carry the same "?" — a column of identical marks that says
             "unknown person" where the truth is "not shown to you". The empty
             slot keeps the labels aligned and claims nothing. */
          entry.author !== null && (
            <Avatar className="size-6">
              {entry.author.image !== null && <AvatarImage src={entry.author.image} alt="" />}
              <AvatarFallback className="text-2xs">
                {initialsFrom(entry.author.name, entry.author.email)}
              </AvatarFallback>
            </Avatar>
          )
        )}
      </span>

      <span className="min-w-0 flex-1 truncate text-sm text-foreground">{entry.label}</span>

      {displayName !== null && (
        <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
          {displayName}
        </span>
      )}

      <time
        dateTime={entry.createdAt.toISOString()}
        className="shrink-0 font-mono text-xs text-muted-foreground-subtle"
      >
        {stampFormat.format(entry.createdAt)}
      </time>

      {/* Faded until hover or focus, never REMOVED until then. One control per
          row in a list this dense reads as a column of buttons asking to be
          pressed, and the stamp is what you scan by until you have already
          decided — but `display: none` takes it out of the tab order, so a
          keyboard user could not reach revert at all. Opacity keeps it
          reachable and keeps the row from reflowing when it appears. */}
      {onRevert !== undefined && (
        <Button
          variant="ghost"
          size="xs"
          aria-label={`Revert to ${entry.label}`}
          className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
          onClick={onRevert}
        >
          <Undo2 aria-hidden className="size-3" />
          Revert to here
        </Button>
      )}
    </li>
  );
}
