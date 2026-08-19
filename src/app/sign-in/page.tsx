import Link from "next/link";

import { z } from "zod";

import { signInWithGitHub } from "@/app/actions";
import { EmailSignInForm } from "@/components/auth/email-sign-in-form";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Sign in",
};

/**
 * A relative path only — `//evil.com` and `https://evil.com` both fail this,
 * which is the point: `callbackUrl` reaches `signIn`'s `redirectTo` below, and
 * an absolute or protocol-relative value there is an open redirect through
 * our own sign-in flow. Malformed or malicious values fall back to `/` rather
 * than failing the page — nothing here trusts this URL, it only chooses where
 * to land.
 */
const SignInSearchParams = z.object({
  callbackUrl: z
    .string()
    .refine((value) => value.startsWith("/") && !value.startsWith("//"))
    .optional(),
});

interface SignInPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * Auth.js routes here via `pages.signIn`, and `proxy.ts` sends every
 * unauthenticated request to a gated route here too, with `callbackUrl` set to
 * wherever they were headed — bound into the form action below so signing in
 * lands back there instead of always at `/`.
 *
 * No "auth unconfigured" branch: `auth.config.ts` throws at import if it
 * isn't, so this route existing at all means it is.
 */
export default async function SignInPage({ searchParams }: SignInPageProps) {
  const parsed = SignInSearchParams.safeParse(await searchParams);
  const callbackUrl = parsed.success ? parsed.data.callbackUrl : undefined;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-medium">Sign in</h1>
        <p className="text-base leading-relaxed text-muted-foreground">
          Every design lives in your account — sign in to start.
        </p>
      </div>

      <form action={signInWithGitHub.bind(null, callbackUrl ?? "/")}>
        <Button type="submit" className="w-full">
          Continue with GitHub
        </Button>
      </form>

      <div className="flex items-center gap-3">
        <Separator className="flex-1" />
        <span className="text-sm tracking-wide text-muted-foreground uppercase">or</span>
        <Separator className="flex-1" />
      </div>

      <EmailSignInForm redirectTo={callbackUrl ?? "/"} />

      <Link
        href="/scenarios"
        className="text-base text-muted-foreground underline-offset-4 hover:underline"
      >
        Try a scenario without signing in
      </Link>
    </main>
  );
}
