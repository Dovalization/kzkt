"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";

import { toast } from "@/components/ui/toast";

interface BranchNoticeProps {
  /** The branch the address asked for and the repository could not answer with. */
  branch: string;
}

/**
 * The address named a branch that had nothing, so say so and correct the URL.
 *
 * **A 404 was the alternative and is worse.** A link that outlived the branch
 * it named is an ordinary thing — the branch was merged, or deleted, or the
 * design moved off it — and answering with "this page could not be found" sends
 * somebody looking for a page rather than for a branch. The design is right
 * there on the default branch, which is where a stranger's link would land
 * anyway.
 *
 * Renders nothing. It exists for the effect, which is the same pair a local
 * design runs inline: say what happened, then make the URL true again.
 * `local-design.tsx`
 */
export function BranchNotice({ branch }: BranchNoticeProps) {
  const router = useRouter();
  const pathname = usePathname();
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
    if (announced.current === branch) return;
    announced.current = branch;

    toast.add({
      title: `No design on ${branch}`,
      description: "Opened the default branch instead.",
    });
    router.replace(pathname, { scroll: false });
  }, [branch, router, pathname]);

  return null;
}
