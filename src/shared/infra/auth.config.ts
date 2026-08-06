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
 * into it. Nothing here touches a database.
 *
 * Providers are empty when auth is unconfigured rather than the whole module
 * throwing, so a fresh clone runs. See `env.ts` for why that is the invariant
 * and not a convenience — and for why checking the one variable this provider
 * needs is the same answer as checking all four.
 */
const { AUTH_GITHUB_ID } = getEnv();

export default {
  providers: AUTH_GITHUB_ID ? [GitHub] : [],
  pages: {
    signIn: "/sign-in",
  },
} satisfies NextAuthConfig;
