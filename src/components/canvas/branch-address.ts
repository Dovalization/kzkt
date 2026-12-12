"use client";

import { usePathname, useRouter } from "next/navigation";

import { removeRememberedBranch, writeRememberedBranch } from "@/workspace/storage/last-branch";

import type { RepositoryHome } from "@/app/scenes";

/**
 * What a design's address means when it says nothing about a branch.
 *
 * `?branch=<default>` and no query are the same view, so only one of them may
 * be written or one view has two addresses.
 *
 * **The repository's OWN default, not the string `main`.** It was `main`
 * outright, which is true for every local repository — `initRepository` starts
 * them there — and false for any remote whose default is something else.
 * The test repository defaults to `sale-prep-2026`, so switching to its `main`
 * stripped the query, and the stripped URL reopened at `sale-prep-2026`: the
 * address named one branch and the canvas drew another.
 */
export const impliedBranch = (home: RepositoryHome): string => home.remote?.defaultBranch ?? "main";

/**
 * Keep the address saying which branch is on screen.
 *
 * **The URL is the authority for which version the canvas shows**, so it has to
 * follow a switch rather than be a thing somebody sets. `replace` rather than
 * `push`: moving branches is not a place in the history you want Back to walk
 * through one commit at a time — Back should leave the design.
 *
 * `scroll: false` because the canvas is not a scrolled document and a jump to
 * the top on every branch change would be a camera reset nobody asked for.
 */
export const useBranchAddress = () => {
  const router = useRouter();
  const pathname = usePathname();

  /*
   * `home` arrives at call time rather than as an argument to the hook, because
   * the component holding this may not have a repository yet and a hook cannot
   * wait for one.
   */
  return (branch: string, home: RepositoryHome) => {
    const { workspaceId, repositoryId, designPath } = home;

    /*
     * The default is recorded by FORGETTING, so a stored value always means
     * "not the default". `DesignLink` has a repository row rather than a
     * `RepositoryHome` and cannot work out what the default is, so the store
     * answers that for it by never holding one.
     */
    if (branch === impliedBranch(home)) {
      removeRememberedBranch({ workspaceId, repositoryId, designPath });
      router.replace(pathname, { scroll: false });
      return;
    }

    writeRememberedBranch({ workspaceId, repositoryId, designPath }, branch);
    router.replace(`${pathname}?branch=${encodeURIComponent(branch)}`, { scroll: false });
  };
};
