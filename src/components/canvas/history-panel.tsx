"use client";

import { useState, useTransition } from "react";

import { History, RotateCcw } from "lucide-react";

import { designHistoryPage } from "@/app/designs/actions";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { initialsFrom } from "@/shared/lib/initials";
import { cn } from "@/shared/utils/cn";

import type { HistoryEntryRecord } from "@/design/storage/history";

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
}

interface EntryRowProps {
  entry: HistoryEntryRecord;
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

export function HistoryPanel({ designId, initialEntries }: HistoryPanelProps) {
  const [entries, setEntries] = useState(initialEntries);
  // Whether the last page came back full. A short page means the log ended,
  // which is cheaper than counting rows to find out.
  const [hasMore, setHasMore] = useState(initialEntries.length >= PAGE_SIZE);
  const [isLoading, startLoading] = useTransition();

  const loadOlder = () => {
    const oldest = entries.at(-1)?.logPosition;
    if (oldest === undefined) return;

    startLoading(async () => {
      const result = await designHistoryPage(designId, oldest);
      if (!result.success) {
        toast.add({ title: "Could not load more history", type: "error" });
        return;
      }

      setEntries((current) => [...current, ...result.data]);
      setHasMore(result.data.length >= PAGE_SIZE);
    });
  };

  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="sm" className="gap-1.5" />}>
        <History aria-hidden className="size-3.5" />
        History
      </DialogTrigger>

      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>History</DialogTitle>
          <DialogDescription>
            Every change to this design, newest first. Undo is your own; this is the
            document&rsquo;s.
          </DialogDescription>
        </DialogHeader>

        {entries.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">
            Nothing yet. Every edit from here on gets a line, with who made it and when.
          </p>
        ) : (
          <ul className="-mx-2 flex max-h-96 flex-col overflow-y-auto">
            {entries.map((entry) => (
              <EntryRow key={entry.logPosition} entry={entry} />
            ))}
          </ul>
        )}

        {hasMore && (
          <Button variant="outline" size="sm" disabled={isLoading} onClick={loadOlder}>
            {isLoading ? "Loading…" : "Load older"}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}

function EntryRow({ entry }: EntryRowProps) {
  const displayName = entry.author?.name ?? entry.author?.email ?? null;

  return (
    <li className="flex items-center gap-2.5 rounded-md px-2 py-1.5">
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
              <AvatarFallback className="text-[0.625rem]">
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
        className={cn("shrink-0 font-mono text-xs text-muted-foreground/70")}
      >
        {stampFormat.format(entry.createdAt)}
      </time>
    </li>
  );
}
