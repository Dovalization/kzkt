import { Skeleton } from "@/components/ui/skeleton";

/**
 * What a page shows while the thing it needs is arriving.
 *
 * **In `ui/` rather than beside any one feature, because they mirror surfaces
 * in three of them** — `workspace/`, `git-provider/` and `auth/`. They are
 * compositions of the `skeleton.tsx` primitive rather than components with
 * behaviour, which is what `ui/` is for.
 *
 * The pairing they have to keep is with the LAYOUT they stand in for, not with
 * the module that renders it: if a list's rows change height, the skeleton for
 * it changes here. That is a real maintenance cost and the reason each one
 * names its target in prose.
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

interface HostPageSkeletonProps {
  host: string;
}

interface RepositoryListSkeletonProps {
  host: string;
}

interface WorkspaceListSkeletonProps {
  label: string;
}

interface ConnectionListSkeletonProps {
  /** How many rows to stand in for — the session already knows the count. */
  connections: number;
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

/**
 * The repositories on one host.
 *
 * **One line a row, unlike the design list's two**, because that is what
 * `repository-list.tsx` renders — `flex items-baseline` rather than a stacked
 * pair. Two skeletons for two lists rather than one with a `lines` prop: the
 * requirement is that each mirrors what lands, and a shape that can be
 * configured into being wrong is not obviously better than one that cannot.
 */
export function RepositoryListSkeleton({ host }: RepositoryListSkeletonProps) {
  return (
    <ul
      className="flex flex-col divide-y divide-border border-y border-border"
      {...busy}
      aria-label={`Reading repositories on ${host}`}
    >
      {[0, 1, 2, 3].map((row) => (
        <li key={row} className="flex items-baseline gap-2 px-3 py-3">
          <Skeleton className="h-4 w-56" />
          <Skeleton className="h-3 w-16" />
        </li>
      ))}
    </ul>
  );
}

/**
 * A host page: the server's name, what it says it is, and its repositories.
 *
 * The wait behind it is a provider round trip — `listRepositories`, the one
 * method left on the port — so this is the fallback for the only remaining
 * depth of `/designs/<host>/...` that had none.
 */
export function HostPageSkeleton({ host }: HostPageSkeletonProps) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <div className="flex flex-col gap-2">
        {/* The host IS known — it came from the URL and needs no call to
            confirm — so it is printed rather than greyed. The repositories are
            what is being fetched. */}
        <h1 className="font-mono text-xl font-medium">{host}</h1>
        <Skeleton className="h-5 w-96 max-w-full" />
      </div>

      <RepositoryListSkeleton host={host} />

      <Skeleton className="h-5 w-40" />
    </main>
  );
}

/**
 * The repositories this browser holds.
 *
 * Taller rows than either list above, because `workspace-list.tsx` stacks a
 * name, a branch and a design list into each one.
 */
export function WorkspaceListSkeleton({ label }: WorkspaceListSkeletonProps) {
  return (
    <ul className="flex flex-col" {...busy} aria-label={label}>
      {[0, 1].map((row) => (
        <li key={row} className="flex flex-col gap-2 border-b border-border py-4 last:border-b-0">
          <Skeleton className="h-5 w-64" />
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-4 w-52" />
        </li>
      ))}
    </ul>
  );
}

/**
 * The connections this account holds.
 *
 * **The row count is known before the wait**, which is unusual here and worth
 * using: the session carries the connection summaries, and what the page is
 * waiting for is only each one's CAPABILITY — one `listRepositories` per
 * readable connection, priced that way at scoping in `docs/MILESTONE-30.md`. So
 * this stands in for exactly as many rows as will land, rather than guessing a
 * plausible number and resizing when the answer arrives.
 */
export function ConnectionListSkeleton({ connections }: ConnectionListSkeletonProps) {
  return (
    <ul
      className="flex flex-col divide-y divide-border border-y border-border"
      {...busy}
      aria-label="Checking what each connection can reach"
    >
      {Array.from({ length: Math.max(connections, 1) }, (_, row) => (
        <li key={row} className="flex items-center justify-between gap-4 px-3 py-3">
          <div className="flex flex-col gap-1">
            <span className="flex items-center gap-2">
              <Skeleton className="size-4 shrink-0 rounded" />
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-3 w-28" />
            </span>
            <Skeleton className="h-4 w-56" />
          </div>
          <Skeleton className="h-8 w-24 rounded-md" />
        </li>
      ))}
    </ul>
  );
}
