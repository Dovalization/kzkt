"use client";

import { usePathname, useRouter } from "next/navigation";

import { rememberBranch } from "@/workspace/storage/last-branch";

import type { RepositoryHome } from "@/app/scenes";

/**
 * The default branch, which the address says by saying nothing.
 *
 * `?branch=main` and no query mean the same thing, so only one of them may be
 * written or the same view has two addresses. Every local repository starts on
 * `main` — `initRepository` — and a remote-backed one is opened at its
 * provider's default, which is the branch this stands in for there.
 */
const IMPLIED = "main";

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
    rememberBranch(home.workspaceId, home.repositoryId, home.designPath, branch);
    const query = branch === IMPLIED ? "" : `?branch=${encodeURIComponent(branch)}`;
    router.replace(`${pathname}${query}`, { scroll: false });
  };
};

export { IMPLIED as IMPLIED_BRANCH };
