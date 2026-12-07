import Link from "next/link";

import { z } from "zod";

import { signInWithGitHub, signInWithSso } from "@/app/actions";
import { DevSignInForm } from "@/components/auth/dev-sign-in-form";
import { Button } from "@/components/ui/button";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { toGitProviderClient } from "@/git-provider/config";
import { devSignInEnabled } from "@/shared/infra/dev-sign-in";
import { env } from "@/shared/infra/env";
import { toSsoConfig } from "@/shared/infra/sso";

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
 * No "auth unconfigured" branch: `auth.config.ts` throws at import unless
 * GitHub is configured or the developer sign-in is armed, so this page always
 * offers one of the two.
 */
export default async function SignInPage({ searchParams }: SignInPageProps) {
  const parsed = SignInSearchParams.safeParse(await searchParams);
  const callbackUrl = parsed.success ? parsed.data.callbackUrl : undefined;
  const sso = toSsoConfig(env);
  const isGitHubConfigured = toGitProviderClient(env, "github") !== undefined;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-medium">Sign in</h1>
        <p className="text-base leading-relaxed text-muted-foreground">
          Every design lives in your account — sign in to start.
        </p>
      </div>

      {isGitHubConfigured && (
        <form action={signInWithGitHub.bind(null, callbackUrl ?? "/")}>
          <Button type="submit" className="w-full">
            <GitProviderMark gitProvider="github" data-icon="inline-start" />
            Continue with GitHub
          </Button>
        </form>
      )}

      {/* Only on a deployment that configured one. An individual never learns
          that single sign-on is a thing this app has. */}
      {sso && (
        <form action={signInWithSso.bind(null, callbackUrl ?? "/")}>
          <Button type="submit" variant="outline" className="w-full">
            Continue with {sso.name}
          </Button>
        </form>
      )}

      {/* The magic link was the second way in and retired with Phase 25 — every
          phase after it assumes a provider identity, and an account with none can
          do nothing the product offers. "Try a scenario without signing in"
          stood here too, and stopped being true when Phase 26 put scenarios
          behind the gate.

          What replaced the link's one useful side effect is below, and only in
          local development: two sessions without two GitHub accounts. */}
      {devSignInEnabled(env) && <DevSignInForm redirectTo={callbackUrl ?? "/"} />}

      <Link href="/" className="text-base text-muted-foreground underline-offset-4 hover:underline">
        Back to the menu
      </Link>
    </main>
  );
}
