import { cookies } from "next/headers";
import Link from "next/link";

import { z } from "zod";

import { signInWithGitHub, signInWithSso } from "@/app/actions";
import { sceneHref } from "@/app/scenes";
import { DevSignInForm } from "@/components/auth/dev-sign-in-form";
import { AppHeader } from "@/components/ui/app-header";
import { Button } from "@/components/ui/button";
import { GitProviderMark } from "@/components/ui/git-provider-mark";
import { findClientHost, toGitProviderClient } from "@/git-provider/config";
import { parseKeptAddress, SignInReturn } from "@/git-provider/connect-return";
import { devSignInEnabled } from "@/shared/infra/dev-sign-in";
import { env } from "@/shared/infra/env";
import { toSsoConfig } from "@/shared/infra/sso";

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Sign in",
};

/** A value that is not a path on this site falls back to the menu rather than failing the page. */
const SignInSearchParams = z.object({
  callbackUrl: SignInReturn.optional(),
  error: z.string().optional(),
});

/** What Auth.js puts in the address where the provider refused, or the person cancelled there. */
const REFUSED_SIGN_IN = "OAuthCallbackError";

/** Where Auth.js keeps the address that a sign-in goes to. It does not put it back after a refusal. */
const KEPT_ADDRESS_COOKIES = ["__Secure-authjs.callback-url", "authjs.callback-url"];

const readKeptAddress = async (): Promise<string | undefined> => {
  const jar = await cookies();
  const kept = KEPT_ADDRESS_COOKIES.map((name) => jar.get(name)?.value).find(Boolean);
  return parseKeptAddress(kept);
};

interface SignInPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * Auth.js routes here via `pages.signIn`, and `proxy.ts` sends every
 * unauthenticated request to a gated route here too, with `callbackUrl` set to
 * wherever they were headed — bound into the form action below so signing in
 * lands back there instead of always at the menu.
 *
 * No "auth unconfigured" branch: `auth.config.ts` throws at import unless
 * GitHub is configured or the developer sign-in is armed, so this page always
 * offers one of the two.
 */
export default async function SignInPage({ searchParams }: SignInPageProps) {
  const parsed = SignInSearchParams.safeParse(await searchParams);
  const { callbackUrl: addressed, error } = parsed.success ? parsed.data : {};
  const isRefused = error === REFUSED_SIGN_IN;
  const homeHref = sceneHref.menu();
  const callbackUrl = addressed ?? (isRefused ? await readKeptAddress() : undefined) ?? homeHref;
  const sso = toSsoConfig(env);
  const isGitHubConfigured =
    toGitProviderClient(env, "github", findClientHost(env, "github")) !== undefined;
  // Auth.js does not say which provider refused, so with single sign-on this could name the wrong one.
  const isRefusedByGitHub = isRefused && isGitHubConfigured && !sso;

  // The header every page has. Its account slot is empty: a sign-in button there would repeat
  // the page.
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader account={null} />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-6">
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold">Sign in</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Sign in to keep designs that only your account opens. Without an account, a design is
            kept in this browser, and anybody who uses this browser can open it.
          </p>
        </div>

        {isRefusedByGitHub && (
          <p
            role="alert"
            className="rounded-md border border-destructive/40 px-3 py-2 text-sm text-destructive"
          >
            GitHub did not sign you in. Nothing changed.
          </p>
        )}

        {isGitHubConfigured && (
          <form action={signInWithGitHub.bind(null, callbackUrl)}>
            <Button type="submit" className="w-full">
              <GitProviderMark gitProvider="github" data-icon="inline-start" />
              Sign in with GitHub
            </Button>
          </form>
        )}

        {/* Only on a deployment that configured one. An individual never learns
          that single sign-on is a thing this app has. */}
        {sso && (
          <form action={signInWithSso.bind(null, callbackUrl)}>
            <Button type="submit" variant="outline" className="w-full">
              Sign in with {sso.name}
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
        {devSignInEnabled(env) && <DevSignInForm redirectTo={callbackUrl} />}

        <Link
          href={homeHref}
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          Back to Home
        </Link>
      </main>
    </div>
  );
}
