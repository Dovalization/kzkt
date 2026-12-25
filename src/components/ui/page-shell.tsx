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
 * OTHER page outside the canvas is a title over a list, and those want a
 * reading measure, not a dashboard.
 *
 * The measure and the gutters are Tailwind's `container`, redefined once in
 * `globals.css` — see the note there for why its stepped default is wrong for a
 * page like this.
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
              "flex min-w-0 items-center gap-2 font-semibold",
              // An address is long and is read letter by letter, so it stands a step down.
              isAddress ? "font-mono text-2xl" : "text-3xl",
            )}
          >
            {title}
          </h1>
          {lede && <p className="text-sm text-muted-foreground">{lede}</p>}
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

export function PageSection({ title, href, actions, children }: PageSectionProps) {
  return (
    <section className="flex flex-col gap-2 pt-2">
      <div className="flex min-h-8 items-center justify-between gap-4">
        <h2 className="text-base font-semibold">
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
