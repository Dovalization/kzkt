import { Skeleton } from "@/components/ui/skeleton";

/**
 * What a page shows while the clone it needs is arriving.
 *
 * **These exist because Phase 39.5 moved the reading into the browser.** The
 * design page used to server-render a finished board, so there was nothing to
 * fill; it assembles the scene after mount now, and a spinner in the middle of
 * an empty page is the cheap answer to that rather than the right one. A shape
 * that matches what lands stops the page from jumping when it does.
 *
 * **Each mirrors the real thing's layout, and that is the whole requirement.**
 * A skeleton whose rows are a different height from the rows it stands in for
 * is worse than no skeleton — it promises one thing and delivers another half a
 * second later, which reads as a bug even when nothing is wrong.
 */

interface BoardSkeletonProps {
  /** What is opening, named so the wait says which design it is for. */
  label: string;
}

interface DesignListSkeletonProps {
  /** The repository being read, for the accessible name. */
  label: string;
}

interface RepositoryPageSkeletonProps {
  projectPath: string;
}

/** `aria-busy` and nothing else: a placeholder is not content to read out. */
const busy = {
  "aria-busy": true,
  "aria-live": "polite",
  role: "status",
} as const;

/**
 * The workspace frame: a header, a board, and a status bar.
 *
 * Deliberately not a grid of fake nodes. What is loading is a whole design, and
 * inventing a plausible one would put shapes on screen that the real board then
 * contradicts — the board's own emptiness is honest about not knowing yet.
 */
export function BoardSkeleton({ label }: BoardSkeletonProps) {
  return (
    <div className="flex h-full min-h-0 flex-col" {...busy} aria-label={label}>
      {/* `h-12`, matching `workspace-header.tsx` exactly, so the real header
          lands where this one stood. */}
      <div className="flex h-12 w-full shrink-0 items-center gap-3 border-b border-border bg-card px-4">
        <Skeleton className="size-5 rounded" />
        <Skeleton className="h-4 w-44" />
        <div className="flex-1" />
        <Skeleton className="h-4 w-24" />
        <Skeleton className="size-7 rounded-full" />
      </div>

      <div className="flex h-10 shrink-0 items-center gap-3 border-b border-border px-4">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-3 w-16" />
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center bg-canvas-field">
        <span className="text-sm text-muted-foreground">Opening {label}…</span>
      </div>

      <div className="flex h-8 shrink-0 items-center gap-3 border-t border-border px-4">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-3 w-12" />
        <div className="flex-1" />
        <Skeleton className="h-3 w-16" />
      </div>
    </div>
  );
}

/**
 * The rows a repository's design list will land in.
 *
 * Three, because a repository with one design and a repository with twenty both
 * look like "a few" until the answer arrives, and three is the count that reads
 * as a list rather than as a single stray row.
 */
export function DesignListSkeleton({ label }: DesignListSkeletonProps) {
  return (
    <ul
      className="flex flex-col divide-y divide-border border-y border-border"
      {...busy}
      aria-label={label}
    >
      {[0, 1, 2].map((row) => (
        // The same `px-3 py-3` and the same two lines as a real row, so the
        // list does not resize when the designs arrive.
        <li key={row} className="flex flex-col gap-1 px-3 py-3">
          <span className="flex items-center gap-2">
            <Skeleton className="size-4 shrink-0 rounded" />
            <Skeleton className="h-4 w-48" />
          </span>
          <Skeleton className="h-4 w-64" />
        </li>
      ))}
    </ul>
  );
}

/**
 * A repository page: its name, the designs in it, and the way back.
 *
 * The heading is a skeleton rather than the real project path, even though the
 * URL has it. The page is one `reach` call away from knowing whether that
 * repository exists at all — printing its name first would assert something
 * this boundary cannot yet stand behind, and a 404 arriving under a confident
 * title is worse than a moment of grey.
 */
export function RepositoryPageSkeleton({ projectPath }: RepositoryPageSkeletonProps) {
  return (
    <main
      className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12"
      {...busy}
      aria-label={`Opening ${projectPath}`}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-6 w-64" />
          <Skeleton className="h-5 w-24" />
        </div>
        <Skeleton className="h-8 w-28 rounded-md" />
      </div>

      <DesignListSkeleton label={projectPath} />

      <Skeleton className="h-5 w-56" />
    </main>
  );
}
