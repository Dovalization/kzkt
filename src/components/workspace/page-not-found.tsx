"use client";

import { usePathname } from "next/navigation";

import { sceneHref } from "@/app/scenes";
import { PageLink, PageMessage } from "@/components/ui/page-message";

/**
 * An address with nothing at it. It does not say more than that: a repository that is not there and
 * one that belongs to somebody else read the same, because the difference would tell that it exists.
 */
export function PageNotFound() {
  const pathname = usePathname();
  const homeHref = sceneHref.menu();
  const designsHref = sceneHref.designs();
  const actions = (
    <>
      <PageLink href={homeHref}>Home</PageLink>
      <PageLink href={designsHref} isMain>
        All designs
      </PageLink>
    </>
  );

  return (
    <PageMessage title="Page not found" fault="missing" actions={actions}>
      <p>
        There is nothing at <b>{pathname}</b>.
      </p>
      <p>The address may be mistyped, or the page may have moved.</p>
    </PageMessage>
  );
}
