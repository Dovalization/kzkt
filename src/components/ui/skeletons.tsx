import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/shared/utils/cn";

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

/**
 * A bar standing in for one line of text, in a box the size of its LINE.
 *
 * **The single biggest source of layout shift, and it is not obvious.** A
 * skeleton bar sized to look like text — `h-4`, roughly a glyph — occupies 16px
 * where the text it replaces occupies its line box: 24px for `text-base`, 20px
 * for `text-sm`. Every row was 13px short, on every list, every time, and the
 * whole page below it jumped when the content landed. Measured at 60px against
 * a real 73px row.
 *
 * So the CONTAINER takes the line height and the bar stays visually light
 * inside it. Two numbers per size, in one place, because they are the thing
 * that has to stay in step with the type scale.
 */
const LINE_BOX = { xl: "h-7", base: "h-6", sm: "h-5", xs: "h-4" } as const;
const BAR = { xl: "h-4", base: "h-3.5", sm: "h-3", xs: "h-2.5" } as const;

interface TextSkeletonProps {
  /** The type size of the text this stands in for. */
  size: keyof typeof LINE_BOX;
  /** A width class — how long the missing text is guessed to be. */
  width: string;
}

function TextSkeleton({ size, width }: TextSkeletonProps) {
  return (
    <span className={cn("flex items-center", LINE_BOX[size])}>
      <Skeleton className={cn(BAR[size], width)} />
    </span>
  );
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

      {/*
        Every height below is measured off the real board rather than chosen:
        the traffic bar is 45px, the bottom panel 111px and the status bar 24px.
        The first version guessed `h-10` and `h-8` and omitted the panel
        entirely, which put the status bar 111px from where it lands.
      */}
      <div className="flex h-[45px] shrink-0 items-center gap-3 border-b border-border px-4">
        <TextSkeleton size="sm" width="w-28" />
        <TextSkeleton size="sm" width="w-16" />
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center bg-canvas-field">
        <span className="text-sm text-muted-foreground">Opening {label}…</span>
      </div>

      <div className="flex h-[111px] shrink-0 flex-col gap-2 border-t border-border px-4 py-3">
        <span className="flex gap-4">
          <TextSkeleton size="sm" width="w-16" />
          <TextSkeleton size="sm" width="w-20" />
        </span>
        <TextSkeleton size="sm" width="w-64 max-w-full" />
      </div>

      <div className="flex h-6 shrink-0 items-center gap-3 border-t border-border px-4">
        <TextSkeleton size="xs" width="w-20" />
        <TextSkeleton size="xs" width="w-12" />
        <div className="flex-1" />
        <TextSkeleton size="xs" width="w-16" />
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
        // `list-row.tsx`'s shape: the icon beside the column rather than above
        // it, so 12 + 24 + 4 + 20 + 12 = 72px, which is what a real row measures.
        <li key={row} className="flex items-start gap-3 px-3 py-3">
          <Skeleton className="mt-0.5 size-4 shrink-0 rounded" />
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <TextSkeleton size="base" width="w-48" />
            <TextSkeleton size="sm" width="w-64" />
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * A repository page: its name, the designs in it, and the way back.
 *
 * The page's own chrome — the header and the container — is NOT here: `PageShell`
 * renders above this boundary, so it arrives at once and only the part that
 * waits is stood in for.
 *
 * The heading is a skeleton rather than the real project path, even though the
 * URL has it. The page is one `reach` call away from knowing whether that
 * repository exists at all — printing its name first would assert something
 * this boundary cannot yet stand behind, and a 404 arriving under a confident
 * title is worse than a moment of grey.
 */
export function RepositoryPageSkeleton({ projectPath }: RepositoryPageSkeletonProps) {
  return (
    <>
      {/* The eyebrow and the marked title, in the order the real page has
        them. Nothing follows the list here any more — the way out moved
        above the name, which is what took the list's length out of the
        layout entirely. */}
      <div className="flex flex-col gap-3">
        <TextSkeleton size="sm" width="w-56" />

        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-2">
            <Skeleton className="size-5 shrink-0 rounded" />
            <TextSkeleton size="xl" width="w-64" />
          </span>
          <Skeleton className="h-8 w-28 rounded-md" />
        </div>
      </div>

      <DesignListSkeleton label={projectPath} />
    </>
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
        // One line, an icon and a right-hand meta — `list-row.tsx`'s shape for
        // a row with nothing true to put on a second line.
        <li key={row} className="flex items-start gap-3 px-3 py-3">
          <Skeleton className="mt-0.5 size-4 shrink-0 rounded" />
          <span className="flex-1">
            <TextSkeleton size="base" width="w-56" />
          </span>
          <span className="mt-0.5">
            <TextSkeleton size="sm" width="w-16" />
          </span>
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
    <>
      <div className="flex flex-col gap-3">
        <TextSkeleton size="sm" width="w-24" />

        <div className="flex flex-col gap-1">
          {/*
          The host IS known — it came from the URL and needs no call to
          confirm — so it is printed rather than greyed. Which PROVIDER serves
          it is not: that comes off the connection. So the mark's box is
          reserved and left grey, which is all the layout needs, since every
          mark is the same size.
        */}
          <h1 className="flex items-center gap-2 font-mono text-xl font-medium">
            <Skeleton className="size-5 shrink-0 rounded" />
            {host}
          </h1>
          <TextSkeleton size="base" width="w-96 max-w-full" />
        </div>
      </div>

      <RepositoryListSkeleton host={host} />
    </>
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
    <ul
      className="flex flex-col divide-y divide-border border-y border-border"
      {...busy}
      aria-label={label}
    >
      {[0, 1].map((row) => (
        <li key={row} className="flex items-start gap-3 px-3 py-3">
          <Skeleton className="mt-0.5 size-4 shrink-0 rounded" />
          <span className="flex flex-1 flex-col gap-1">
            <TextSkeleton size="base" width="w-64" />
            <TextSkeleton size="sm" width="w-52" />
          </span>
          <span className="mt-0.5">
            <TextSkeleton size="sm" width="w-20" />
          </span>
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
          <div className="flex flex-col gap-0.5">
            <span className="flex items-center gap-2">
              <Skeleton className="size-4 shrink-0 rounded" />
              <TextSkeleton size="base" width="w-20" />
              <TextSkeleton size="sm" width="w-28" />
            </span>
            <TextSkeleton size="sm" width="w-56" />
          </div>
          <Skeleton className="h-8 w-24 rounded-md" />
        </li>
      ))}
    </ul>
  );
}
