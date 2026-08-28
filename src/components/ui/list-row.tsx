import Link from "next/link";

import { cn } from "@/shared/utils/cn";

import type { ReactNode } from "react";

/**
 * One thing in a list, wherever the list is.
 *
 * **Three lists showed the same kind of thing three ways.** A design in a
 * repository was an icon over a title over a mono path, with dividers. A
 * repository on a host was one baseline-aligned line with no icon. A repository
 * in the workspace had no dividers at all, a bigger mono name, and its designs
 * wrapped underneath as bare links. Same idea — a named thing you open, with
 * some state beside it — rendered by three sets of decisions.
 *
 * **Slots rather than a template**, which is the part that matters. A repository
 * row has nothing true to put on a second line, and a shape that demanded one
 * would have invented filler. What is shared is where things SIT: the icon at
 * the left, the title first, state beside it, the branch or count to the right,
 * a control after that. A row that skips a slot still lines up with one that
 * fills it.
 */

interface ListProps {
  children: ReactNode;
}

/** The rules above, below and between. `border-y` so a list is bounded. */
export function List({ children }: ListProps) {
  return (
    <ul className="flex flex-col divide-y divide-border border-y border-border">{children}</ul>
  );
}

interface ListRowProps {
  /** Sized `size-4` by the caller, so a provider mark and a lucide glyph agree. */
  icon?: ReactNode;
  title: ReactNode;
  /** State that qualifies the title — `Private`, `No remote`. Beside it. */
  badges?: ReactNode;
  /** A second line: a path, the designs inside, what it holds. */
  secondary?: ReactNode;
  /** Right-aligned: a branch, a count, when it changed. */
  meta?: ReactNode;
  /**
   * A control at the end.
   *
   * Outside the link when there is one, because a button inside an anchor is
   * either a nested interactive element or a click the row swallows.
   */
  action?: ReactNode;
  /** Makes the row's body a link. Omit for a row whose links are inside it. */
  href?: string;
}

export function ListRow({ icon, title, badges, secondary, meta, action, href }: ListRowProps) {
  const body = (
    <>
      {/* `mt-0.5` rather than `items-center`: the icon aligns to the FIRST
          line's optical centre, so a row that grows a second line does not
          slide its icon down the side. */}
      {icon && <span className="mt-0.5 shrink-0 text-muted-foreground">{icon}</span>}

      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {title}
          {badges}
        </span>
        {secondary}
      </span>

      {meta && <span className="mt-0.5 flex shrink-0 items-center gap-3">{meta}</span>}
    </>
  );

  return (
    <li className={cn("flex items-start", action && "pr-3")}>
      {href ? (
        <Link
          href={href}
          className="group flex min-w-0 flex-1 items-start gap-3 px-3 py-3 transition-colors hover:bg-accent/40"
        >
          {body}
        </Link>
      ) : (
        <div className="flex min-w-0 flex-1 items-start gap-3 px-3 py-3">{body}</div>
      )}

      {/* `mt-0.5`, like the meta beside it: both are the row's right-hand
          group, and centring one in a two-line row put the control half a line
          below the branch it sits next to. On a single-line row the two
          alignments are the same, which is why this only showed up once rows
          grew a second line. */}
      {action && <span className="mt-0.5 flex shrink-0 items-center">{action}</span>}
    </li>
  );
}

interface RowTitleProps {
  /**
   * For a title that IS an address — a host, a repository path.
   *
   * The same rule `PageHeading` follows, and it exists because the two were
   * disagreeing: a repository was mono as a page title and sans as a row title,
   * so the identical string wore two faces depending on which page you were
   * looking at.
   */
  isAddress?: boolean;
  children: ReactNode;
}

/** The name of the thing. One size across every list, underlined on hover. */
export function RowTitle({ isAddress = false, children }: RowTitleProps) {
  return (
    <span
      className={cn(
        "truncate text-base underline-offset-4 group-hover:underline",
        isAddress && "font-mono text-sm",
      )}
    >
      {children}
    </span>
  );
}

interface RowSecondaryProps {
  children: ReactNode;
}

/** The line under it — a path, a set of designs. Mono, because it is an address. */
export function RowSecondary({ children }: RowSecondaryProps) {
  return <span className="font-mono text-sm text-muted-foreground">{children}</span>;
}

interface RowMetaProps {
  children: ReactNode;
}

/** A branch, a count. Mono and quiet, the way the status bar sets them. */
export function RowMeta({ children }: RowMetaProps) {
  return (
    <span className="flex items-center gap-1.5 font-mono text-sm text-muted-foreground-subtle">
      {children}
    </span>
  );
}
