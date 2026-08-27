"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";

import { toast } from "@/components/ui/toast";

import { useRepositoryBinding } from "./design-provider";

/**
 * The address named a branch that nothing has, so say so and correct the URL.
 *
 * **A 404 was the first alternative and is worse.** A link that outlived the
 * branch it named is an ordinary thing — merged, deleted, or the design moved
 * off it — and "this page could not be found" sends somebody looking for a page
 * rather than for a branch. The design is on the default branch, which is where
 * a stranger's link lands anyway.
 *
 * **The second alternative was letting the SERVER decide, and that was the
 * bug.** The page can only ask the provider, and a branch made in this browser
 * and never pushed is invisible to it — so switching to a local-only branch
 * bounced straight back to the default with "no design on it". The page reports
 * what it could not read; the working copy is what turns that into a verdict,
 * and `unknownBranch` is the verdict.
 *
 * Renders nothing. It exists for the effect, which is the same pair a local
 * design runs inline: say what happened, then make the URL true again.
 * `local-design.tsx`
 */
export function BranchNotice() {
  const repository = useRepositoryBinding();
  const router = useRouter();
  const pathname = usePathname();
  const branch = repository?.snapshot.unknownBranch;

  /*
   * Said once per branch, because the effect runs more than once per arrival.
   *
   * React's development Strict Mode mounts, unmounts and remounts, so the
   * effect fires twice and two identical toasts stack — and `router.replace`
   * below can re-run it again. A ref survives the remount (the fiber is the
   * same), so this is the one guard that holds for both.
   */
  const announced = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (branch === undefined || announced.current === branch) return;
    announced.current = branch;

    toast.add({
      title: `No branch ${branch}`,
      description: "Opened the default branch instead.",
    });
    router.replace(pathname, { scroll: false });
  }, [branch, router, pathname]);

  return null;
}
