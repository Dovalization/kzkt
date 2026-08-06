import Link from "next/link";
import { redirect } from "next/navigation";

import { signInWithGitHub } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { getEnv } from "@/shared/infra/env";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Sign in",
};

/**
 * Auth.js routes here via `pages.signIn`, and it is also reachable directly.
 *
 * With auth unconfigured this route should not exist rather than render a
 * broken button, so it 404s — `notFound()` would be equivalent, but a redirect
 * home is friendlier for the case that actually happens: someone following an
 * old link in a deploy that has no OAuth app.
 */
export default function SignInPage() {
  const { AUTH_GITHUB_ID } = getEnv();
  if (!AUTH_GITHUB_ID) redirect("/");

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-medium">Sign in</h1>
        <p className="text-base leading-relaxed text-muted-foreground">
          The canvas works without an account — designs are saved in this browser. Signing in keeps
          them across devices.
        </p>
      </div>

      <form action={signInWithGitHub}>
        <Button type="submit" className="w-full">
          Continue with GitHub
        </Button>
      </form>

      <Link href="/" className="text-base text-muted-foreground underline-offset-4 hover:underline">
        Back to the canvas
      </Link>
    </main>
  );
}
