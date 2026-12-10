import Link from "next/link";

import { sceneHref } from "@/app/scenes";

import type { ReactNode } from "react";

/**
 * The bar across the top of the app, wherever you are.
 *
 * **It was the canvas's own and is now everyone's.** The board had a header
 * naming the product and the document; every page outside it had none, and put
 * the account menu at the BOTTOM instead — so moving between a list and a
 * design changed where you were, who you were and how to get home, all at once.
 * What varies between contexts is the middle and the controls, which is what
 * the two slots are for.
 *
 * **In `ui/` and taking `account` as a node rather than importing it.**
 * `AccountPanel` is a Server Component that reads the session; a shared shell
 * that imported it would make every caller's rendering depend on a feature it
 * has no other business with. `Workspace` already threaded it this way.
 */

interface AppHeaderProps {
  /** `AccountPanel`, server-rendered and handed through. */
  account: ReactNode;
  /**
   * What this context puts beside the wordmark — a document title, a
   * breadcrumb, nothing.
   */
  children?: ReactNode;
  /** Controls belonging to this context, left of the account. */
  actions?: ReactNode;
}

export function AppHeader({ account, children, actions }: AppHeaderProps) {
  return (
    <header className="relative flex h-12 w-full shrink-0 items-center gap-2 border-b border-border bg-card px-4">
      {/*
        Tracked TIGHTER than its natural advance, not wider. Martian Mono sets
        at 0.7em where a typical mono is 0.6, so KZKT is already a wide word --
        letterspacing on top would spread four consonants into four separate
        marks. Pulled in, they read as one.
      */}
      <Link
        href={sceneHref.menu()}
        className="shrink-0 font-mono text-2xl font-bold tracking-[-0.1em] text-foreground"
        aria-label="KZKT home"
      >
        KZKT
      </Link>

      {children}

      <div data-header-controls className="ml-auto flex items-center gap-2">
        {actions}
        {account}
      </div>
    </header>
  );
}
