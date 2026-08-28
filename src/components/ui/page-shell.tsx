import Link from "next/link";

import { AppHeader } from "@/components/ui/app-header";
import { cn } from "@/shared/utils/cn";

import type { ReactNode } from "react";

/**
 * The shape every list page in this app shares.
 *
 * **Two page types, and telling them apart is the decision here.** The landing
 * page is `max-w-4xl` because it carries a wordmark, a pair of stats and a
 * three-column card grid that has nowhere to go at a narrower measure. Every
 * OTHER page outside the canvas is a title over a list — repositories, hosts,
 * designs, connections, scenarios — and those want a reading measure, not a
 * dashboard.
 *
 * They had drifted into a mixture: `/designs` was `max-w-4xl` with `gap-8` and a
 * `text-2xl` title, and every page it links to was `max-w-2xl` with `gap-6` and
 * `text-xl`, so following a link narrowed the container by a third and shrank
 * the heading.
 *
 * The measure and the gutters are Tailwind's `container`, redefined once in
 * `globals.css` — see the note there for why its stepped default is wrong for a
 * page like this.
 *
 * **A component rather than a documented convention**, because a convention is
 * a thing six files re-follow and this is a thing they cannot get wrong.
 *
 * **And a component rather than a `layout.tsx`, which is where this belongs and
 * cannot go.** Next's route groups are the idiomatic way to share a layout with
 * some routes and not others, and they would fit four of these six pages. They
 * do not fit the other two: `designs/[...address]` serves a host, a repository
 * AND the canvas from one file, so a layout there would put this header on the
 * board. Telling them apart means re-parsing the address the page already
 * parses, and the canvas header additionally reads a store from a provider that
 * wraps only the canvas.
 *
 * One mechanism for six pages beats a layout for four and this for two. Splitting
 * the canvas onto its own prefix so layouts could own the chrome was asked and
 * declined on 2026-08-28 — `docs/MILESTONE-38.md` has the measurement, what the
 * split would NOT have bought, and what would reopen it.
 */

interface PageShellProps {
  /** `AccountPanel`, server-rendered and handed through — see `AppHeader`. */
  account: ReactNode;
  children: ReactNode;
}

export function PageShell({ account, children }: PageShellProps) {
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader account={account} />
      <main className="container flex flex-1 flex-col gap-6 py-12">{children}</main>
    </div>
  );
}

interface PageHeadingProps {
  /**
   * The way out, above the title.
   *
   * Above rather than below, and it is not only a navigation preference: a link
   * under a list of unknown length moves whenever that length is not what the
   * loading skeleton guessed. Nothing below can move what is above it.
   */
  back?: { href: string; label: string };
  title: ReactNode;
  lede?: ReactNode;
  /** A control belonging to the page as a whole, right of the title. */
  actions?: ReactNode;
  /** For a title that is an ADDRESS — a host, a repository, an id. */
  isAddress?: boolean;
}

export function PageHeading({ back, title, lede, actions, isAddress = false }: PageHeadingProps) {
  return (
    <div className="flex flex-col gap-3">
      {back && (
        <Link
          href={back.href}
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          {back.label}
        </Link>
      )}

      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          {/*
            `flex` unconditionally, so a title carrying a provider's mark needs
            no second shape. A plain string is unaffected by it.
          */}
          <h1
            className={cn(
              "flex min-w-0 items-center gap-2 text-xl font-medium",
              isAddress && "font-mono",
            )}
          >
            {title}
          </h1>
          {lede && <p className="text-base text-muted-foreground">{lede}</p>}
        </div>

        {actions}
      </div>
    </div>
  );
}

interface PageSectionProps {
  title: ReactNode;
  /**
   * Makes the heading the way in.
   *
   * A section that shows a host's repositories IS the entrance to that host's
   * own page, so the heading carries the link rather than a "see all" beside
   * it.
   */
  href?: string;
  /** A control belonging to the section, right of its heading. */
  actions?: ReactNode;
  children: ReactNode;
}

/**
 * A second thing on a page that already has one.
 *
 * **No rule of its own, because its list already draws one.** A section used to
 * carry `border-t`, and a `List` is bounded top and bottom — so a list at the
 * end of one section sat 24px above the next section's rule, and two lines that
 * close a gap read as a double divider. Measured on `/designs`: one at y=339
 * closing Recent, another at y=363 opening the host below it.
 *
 * What separates sections is the heading and the space above it. What bounds a
 * list is the list.
 */
export function PageSection({ title, href, actions, children }: PageSectionProps) {
  return (
    <section className="flex flex-col gap-2 pt-2">
      <div className="flex min-h-8 items-center justify-between gap-4">
        <h2 className="text-base font-medium">
          {href ? (
            <Link href={href} className="underline-offset-4 hover:underline">
              {title}
            </Link>
          ) : (
            title
          )}
        </h2>
        {actions}
      </div>
      {children}
    </section>
  );
}
