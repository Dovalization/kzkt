import GitHub from "next-auth/providers/github";

import { getEnv } from "@/shared/infra/env";

import type { NextAuthConfig } from "next-auth";

/**
 * The edge-safe half of the auth config.
 *
 * This file must never import the Prisma adapter, or anything that reaches it.
 * `proxy.ts` runs on the edge runtime and Prisma does not, and the failure mode
 * is nasty: everything builds and runs locally, then the deploy fails — or
 * worse, only the proxy fails, so the app half-works.
 *
 * The adapter lives in `auth.ts`, which is Node-only, and this config is spread
 * into it. Nothing here touches a database — the check below reads
 * `DATABASE_URL` as a string, it never connects to one.
 *
 * **This is where "an account is required" (invariant 12, reversed
 * 2026-08-07, `docs/MILESTONE-9.md`) is actually enforced.** `env.ts` keeps
 * these four fields optional in its own parsed type because that module is
 * also imported from Client Components, where they always read as `undefined`
 * regardless of what is configured — this file is never bundled to the
 * client, and both `proxy.ts` and `auth.ts` import it, so the throw below
 * fires on every request and every server action rather than being deferred
 * to whichever one runs first.
 */
const { AUTH_SECRET, AUTH_GITHUB_ID, AUTH_GITHUB_SECRET, DATABASE_URL } = getEnv();

if (!AUTH_SECRET || !AUTH_GITHUB_ID || !AUTH_GITHUB_SECRET || !DATABASE_URL) {
  throw new Error(
    "Auth is required: set AUTH_SECRET, AUTH_GITHUB_ID, AUTH_GITHUB_SECRET, and DATABASE_URL. See .env.example.",
  );
}

/**
 * GitHub only. The email provider is added in `auth.ts` instead, because it
 * needs an adapter and this config deliberately has none — see the comment on
 * it there.
 */
export default {
  providers: [GitHub],
  pages: {
    signIn: "/sign-in",
    // Where Auth.js lands you after a magic link has been sent, rather than
    // its own unstyled default.
    verifyRequest: "/sign-in/check-email",
  },
} satisfies NextAuthConfig;
