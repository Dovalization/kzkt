import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";

import {
  applyConnectionUpdate,
  buildPublicConnections,
  buildSignInConnection,
  parseConnections,
  SignedInAccount,
  withConnection,
} from "@/git-provider/identity";
import { refreshConnections } from "@/git-provider/storage/credential-exchange";
import { toAccountLogin, toGitHubLogin } from "@/shared/infra/account-login";
import authConfig from "@/shared/infra/auth.config";
import { DeveloperEmail, devSignInEnabled, toDeveloperName } from "@/shared/infra/dev-sign-in";
import { env } from "@/shared/infra/env";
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
 * rather than something that refuses. `tests/dev-sign-in.test.ts` exhausts it;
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

export const { auth, handlers, signIn, signOut, unstable_update } = NextAuth({
  ...authConfig,
  providers: [...authConfig.providers, ...developerProviders],
  session: { strategy: "jwt" },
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
    /**
     * The one place a provider credential enters and stays fresh.
     *
     * `account` is present only on the sign-in call, which is the only moment
     * the provider hands over a token at all. Every request after that arrives
     * with the credential already on the token, and the job is to notice when
     * it is due for a refresh.
     *
     * **The rules are in `git-provider/identity.ts`, not here.** This module is
     * stubbed wholesale in tests — `tests/stubs/auth.ts` — so anything with a
     * decision in it would be untestable by construction.
     */
    async jwt({ token, user, account, profile, trigger, session }) {
      /*
       * `user.id` is the fallback because Auth.js's own types make both
       * optional, and a sign-in with neither has nothing to key on at all.
       */
      const signedInAs = account?.providerAccountId ?? user?.id;
      if (signedInAs !== undefined) token.sub = signedInAs;

      // `unstable_update` arrives here, and it is the only way a connection is
      // added or removed after sign-in. What it may ask for, and what it is
      // refused, is `applyConnectionUpdate`.
      if (trigger === "update") {
        token["connections"] = applyConnectionUpdate(
          parseConnections(token["connections"]),
          session,
        );
        return token;
      }

      if (account) {
        const accountSignIn = {
          authProviderId: account.provider,
          profile,
          email: user?.email,
          accountId: token.sub ?? "",
        };
        token["login"] = toAccountLogin(accountSignIn);
        token["gitHubLogin"] = toGitHubLogin(accountSignIn);
        const parsed = SignedInAccount.safeParse(account);
        const connection = parsed.success
          ? buildSignInConnection(account.provider, parsed.data)
          : undefined;
        // Absent for SSO and for the developer sign-in, neither of which is a
        // provider. Left absent rather than marked expired: there was never a
        // credential to expire.
        if (connection) token["connections"] = withConnection({}, connection);
        return token;
      }

      const connections = parseConnections(token["connections"]);
      if (Object.keys(connections).length === 0) return token;

      token["connections"] = await refreshConnections(connections, Date.now());
      return token;
    },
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
});

/**
 * A session, or null when nobody is signed in.
 *
 * Used to be layered behind a three-case `SessionStatus` — `unconfigured` was
 * a real, supported state under invariant 12, and two callers needed to tell
 * it apart from `unauthenticated`. It's gone along with that invariant:
 * `auth.config.ts` throws at import if auth isn't configured, so by the time
 * this function can run, it always is. Two states collapse to one function.
 */
export async function currentUser(): Promise<User | null> {
  const session = await auth();
  return session?.user ?? null;
}
