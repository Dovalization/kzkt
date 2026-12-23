import { cache } from "react";
import { cookies } from "next/headers";
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";

import { buildPublicConnections, parseConnections } from "@/git-provider/identity";
import authConfig from "@/shared/infra/auth.config";
import { DeveloperEmail, devSignInEnabled, toDeveloperName } from "@/shared/infra/dev-sign-in";
import { env } from "@/shared/infra/env";
import { readingJwtCallback, refreshingJwtCallback } from "@/shared/infra/session-jwt";
import { canRefreshInRequest } from "@/shared/infra/session-read";
import { markSignOut } from "@/shared/infra/session-token";
import { readSignOutMark, withSignOutMark } from "@/shared/infra/sign-out-mark";
import { isEntitled } from "@/shared/infra/sso";

import type { GitProviderConnection, PublicConnection } from "@/git-provider/identity";
import type { User } from "next-auth";

/**
 * `Session` is two channels wearing one type, and the difference matters more
 * than the fields do.
 *
 * `unstable_update` takes a `Partial<Session>`, so anything passed through it
 * has to be declared here — which means **`Session` will appear to carry fields
 * it never carries at runtime.** `connect` and `disconnect` are INPUT: they
 * exist to be read by the `jwt` callback and are never written by the `session`
 * one, so a component that reads `session.connect` reads `undefined`, always.
 *
 * `connections` is the OUTPUT, and it is the redacted summary rather than the
 * set: no access token, no refresh token, nothing that is a credential.
 *
 * The rule for anyone adding a field: the `session` callback is the gate. A
 * field it does not write cannot reach a client, and a field it does write
 * reaches every client, so put nothing there that would be a secret.
 */
declare module "next-auth" {
  interface Session {
    /** Output. Redacted, and safe to serialise. */
    connections?: PublicConnection[];
    /** Input to `unstable_update` only. Never on a session a client sees. */
    connect?: GitProviderConnection;
    /** Input to `unstable_update` only. The key of a connection to remove. */
    disconnect?: string;
    /**
     * The address of the account's "My local designs". Absent on a session from before ADR-047,
     * which signs in again to get one.
     */
    login?: string;
    /** The GitHub login in GitHub's own case, for a GitHub sign-in only. */
    gitHubLogin?: string;
  }
}

/**
 * The guard is `devSignInEnabled`, and it is the whole of it. When that is
 * false the provider is not in the list at all, so there is nothing to reach
 * rather than something that refuses. `tests/shared/dev-sign-in.test.ts` exhausts it;
 * what no test here can reach is this one line of wiring, which is why the
 * decision lives in a module that is not stubbed.
 */
const developerProviders = devSignInEnabled(env)
  ? [
      Credentials({
        id: "dev",
        name: "Local development",
        credentials: { email: { label: "Email", type: "email" } },
        authorize: async (raw) => {
          const parsed = DeveloperEmail.safeParse(raw?.["email"]);
          if (!parsed.success) return null;

          const email = parsed.data;
          return { id: email, email, name: toDeveloperName(email) };
        },
      }),
    ]
  : [];

export const { auth, handlers, signIn, signOut, unstable_update } = NextAuth(async (request) => {
  // A refresh rotates the refresh token, so it runs only where the new cookie is written. ADR-051.
  const canRefresh = canRefreshInRequest(request);
  const jwt = canRefresh ? refreshingJwtCallback : readingJwtCallback;
  const signedOutAtMs = readSignOutMark(await cookies());
  return {
    ...authConfig,
    providers: [...authConfig.providers, ...developerProviders],
    events: { signOut: markSignOut },
    callbacks: {
      /**
       * The only gate this app applies, and it applies it to one provider.
       *
       * Entitlement is the identity layer's — an IdP will not issue tokens for a
       * user the application is not assigned to, so the common case is already
       * decided before anything reaches here. `SSO_REQUIRED_GROUP` covers the one
       * that is not: an IdP application fronting more than one audience.
       *
       * The rule is `isEntitled`, in `sso.ts`, because this module is stubbed
       * wholesale in tests — a gate whose decision cannot be tested is a gate
       * nobody has checked.
       */
      signIn({ account, profile }) {
        if (account?.provider !== "sso") return true;
        return isEntitled(profile, env.SSO_REQUIRED_GROUP);
      },
      jwt: withSignOutMark(jwt, signedOutAtMs),
      /**
       * `session` is Auth.js's CLIENT-facing shape, so a provider CREDENTIAL is
       * deliberately not on it. Nothing sends a session to the browser today —
       * there is no `SessionProvider` anywhere — but "nothing does today" is
       * exactly how a token ends up in a client bundle later, when somebody adds
       * one for an unrelated reason.
       *
       * What does cross is `buildPublicConnections`, which is the same set with
       * every token dropped: which provider, which host, what it can do, whether it
       * is dead. That is what a page listing your connections needs, and it is
       * safe to serialise — so the redaction is a function with a test on it
       * rather than a step somebody has to remember not to skip.
       *
       * `session.user.id` comes from the JWT, so it is only as fresh as the
       * token. That is fine for an owner check and wrong for anything that needs
       * live user state.
       */
      session({ session, token }) {
        if (token.sub) session.user.id = token.sub;
        const login = token["login"];
        if (typeof login === "string") session.login = login;
        const gitHubLogin = token["gitHubLogin"];
        if (typeof gitHubLogin === "string") session.gitHubLogin = gitHubLogin;

        session.connections = buildPublicConnections(parseConnections(token["connections"]));
        return session;
      },
    },
  };
});

/**
 * A session, or null when nobody is signed in.
 *
 * Used to be layered behind a three-case `SessionStatus` — `unconfigured` was
 * a real, supported state under invariant 12, and two callers needed to tell
 * it apart from `unauthenticated`. It's gone along with that invariant:
 * `auth.config.ts` throws at import if auth isn't configured, so by the time
 * this function can run, it always is. Two states collapse to one function.
 *
 * `cache` makes the components of one render share a single read of the token, and a bad token then
 * logs one error for a page rather than one for each component that asks.
 */
export const currentUser = cache(async (): Promise<User | null> => {
  const session = await auth();
  return session?.user ?? null;
});
