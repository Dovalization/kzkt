import { z } from "zod";

/**
 * Signing in as somebody, in local development only.
 *
 * Phase 25 retired the magic link, and with it the trick `CLAUDE.md` named:
 * with Resend unconfigured the link printed to the dev console, which is how
 * you held two sessions with one GitHub account. Two identities are what a
 * second account buys, and a second GitHub account is a poor answer to a
 * local-development problem.
 *
 * **What it was built to verify has changed shape.** Phase 27 removed the
 * owner/editor/viewer split, so the question is no longer "what can an invited
 * editor do" — it is the narrower one that outlives sharing entirely: that one
 * account cannot reach another's design at all. Still two sessions, still the
 * same reason.
 *
 * **This is an authentication bypass, and it is treated as one.** The decision
 * of whether it exists at all is `devSignInEnabled`, kept here — pure, and
 * separate from `auth.ts` for the reason that module is stubbed wholesale in
 * tests: a bypass whose guard cannot be tested is a bypass with no guard.
 *
 * Three things have to be true before it is reachable, and only the first two
 * are guards. `NODE_ENV` is not `production`, which Next inlines at build so a
 * production bundle has the branch eliminated rather than merely unentered. An
 * explicit `DEV_SIGN_IN` is set, so a development build deployed somewhere by
 * accident still refuses. And the provider is declared in `auth.ts` rather than
 * `auth.config.ts` — the same structural slot the magic link occupied, for the
 * same reason: it needs Prisma to find a user, and the edge config `proxy.ts`
 * builds from cannot run Prisma.
 */

/** What the two variables are called, so the test and the caller cannot drift. */
export interface DevSignInEnvironment {
  NODE_ENV: "development" | "test" | "production";
  DEV_SIGN_IN?: string | undefined;
}

/**
 * Both conditions, and neither is redundant.
 *
 * The opt-in is not, because `NODE_ENV` alone would arm this anywhere somebody
 * forgot to set it — a preview deploy, a container default, a misconfigured CI.
 * A second variable means enabling a bypass is something a person did on
 * purpose, in a file they can see, rather than something that happened to them.
 *
 * **And it is `=== "development"`, not `!== "production"`,** which departs from
 * the idiom `prisma.ts` and `design-provider.tsx` use. For a bypass an
 * allow-list beats a deny-list: a fourth value of `NODE_ENV` — a `staging`
 * somebody adds — arms a deny-list silently and leaves an allow-list alone. It
 * also means this is off under `test`, where nothing needs it and an armed
 * bypass is one more thing a suite could accidentally lean on.
 */
export const devSignInEnabled = (environment: DevSignInEnvironment): boolean =>
  environment.NODE_ENV === "development" && environment.DEV_SIGN_IN === "1";

/**
 * The address to sign in as.
 *
 * Trimmed and lowercased, because the whole point is arriving back at the SAME
 * account you used last time — and `Alice@Example.test` reaching a different
 * row from `alice@example.test` would make two sessions that look like one
 * person and are not, which is exactly the confusion this exists to remove.
 */
export const DeveloperEmail = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("That does not look like an email address."));

/** A name to show, derived rather than asked for — nobody is testing names. */
export const toDeveloperName = (email: string): string => email.split("@")[0] ?? email;
