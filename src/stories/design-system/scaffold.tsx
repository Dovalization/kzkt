import { cn } from "@/shared/utils/cn";

import type { ReactNode } from "react";

/**
 * The page furniture the three Design System stories share.
 *
 * Extracted at the third copy, which is the project's rule — `Icons` wrote it,
 * `Typography` duplicated it, and `Colours` would have been the third. Not a
 * component library: these exist to lay out a reference page, and nothing the
 * app ships is allowed to import them. That is also why they live here rather
 * than in `components/ui` — a helper that only Storybook renders belongs beside
 * the stories, where a reader looking for shipped UI will not trip over it.
 *
 * The filename has no `.stories.` in it deliberately: `main.ts` globs
 * `../src/**‍/*.stories.@(ts|tsx)`, so this is picked up as an ordinary module
 * and never indexed as a story with no exports.
 */

/** A titled band with a one-line note under it, and its contents in a wrapping row. */
export function Section({
  title,
  hint,
  children,
  /** Swap the wrapping row for a plain block, for contents that stack. */
  stacked = false,
}: {
  title: string;
  hint: string;
  children: ReactNode;
  stacked?: boolean;
}) {
  return (
    <section className="flex flex-col gap-3 pb-10">
      <div>
        <h2 className="text-sm font-medium text-foreground">{title}</h2>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <div className={cn(stacked ? "flex flex-col gap-2" : "flex flex-wrap gap-3")}>{children}</div>
    </section>
  );
}

/** One card in a `Section`'s row, captioned underneath. */
export function Tile({
  name,
  children,
  className,
}: {
  name: string;
  children: ReactNode;
  className?: string | undefined;
}) {
  return (
    <div
      className={cn(
        "flex w-28 flex-col items-center gap-2 rounded-lg border border-border bg-card p-4",
        className,
      )}
    >
      {children}
      <span className="text-center text-xs text-muted-foreground">{name}</span>
    </div>
  );
}
