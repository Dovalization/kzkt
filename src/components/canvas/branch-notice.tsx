"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";

import { toast, toNamedMessage } from "@/components/ui/toast";

import { useRepositoryBinding } from "./design-provider";

/**
 * The address named a branch that nothing has, so say so and correct the URL.
 *
 * The page can only ask the provider, and a branch made in this browser and never pushed is invisible
 * to it, so the working copy is what turns what the page could not read into a verdict.
 *
 * Renders nothing. It exists for the effect, which is the same pair a local design runs inline: say
 * what happened, then make the URL true again.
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
      ...toNamedMessage({
        action: "Could not find",
        name: branch,
        thing: "the branch",
        sentence: "Opened the default branch instead.",
      }),
      type: "warning",
    });
    router.replace(pathname, { scroll: false });
  }, [branch, router, pathname]);

  return null;
}
