import Image from "next/image";
import Link from "next/link";

import { sceneHref } from "@/app/scenes";

import type { ReactNode } from "react";

/**
 * The bar across the top of the app, wherever you are.
 *
 * **In `ui/` and taking `account` as a node rather than importing it.**
 * `AccountPanel` is a Server Component that reads the session; a shared shell
 * that imported it would make every caller's rendering depend on a feature it
 * has no other business with.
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
        The file is exempt from the sign-in gate by its exact path, in
        `proxy-exemptions.ts`: gated, a visitor gets a broken image. The thin
        joins vanish below 16px tall, so the mark is never drawn smaller.
      */}
      <Link href={sceneHref.menu()} className="shrink-0" aria-label="Home">
        <Image src="/brand/kzkt-wordmark-on-dark.svg" alt="KZKT" width={103} height={24} />
      </Link>

      {children}

      <div data-header-controls className="ml-auto flex items-center gap-2">
        {actions}
        {account}
      </div>
    </header>
  );
}
