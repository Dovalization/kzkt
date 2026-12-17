"use client";

import { usePathname } from "next/navigation";

import { signInWithGitHub } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { GitProviderMark } from "@/components/ui/git-provider-mark";

/** Signs in and comes back to this page, so a visitor's design in the tab is still on screen. */
export function SignInButton() {
  const pathname = usePathname();
  const signInHere = signInWithGitHub.bind(null, pathname);

  return (
    <form action={signInHere}>
      <Button type="submit" size="sm" variant="outline">
        <GitProviderMark gitProvider="github" data-icon="inline-start" />
        Sign in<span className="max-sm:hidden"> with GitHub</span>
      </Button>
    </form>
  );
}
