import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";

import {
  applyConnectionUpdate,
  readConnections,
  SignedInAccount,
  signInConnection,
  summariseConnections,
  withConnection,
} from "@/git-provider/identity";
import { refreshConnections } from "@/git-provider/storage/session";
import authConfig from "@/shared/infra/auth.config";
import { DeveloperEmail, devSignInEnabled, toDeveloperName } from "@/shared/infra/dev-sign-in";
import { env } from "@/shared/infra/env";
import { isEntitled } from "@/shared/infra/sso";

import type { GitProviderConnection, GitProviderConnectionSnapshot } from "@/git-provider/identity";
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
    connections?: GitProviderConnectionSnapshot[];
    /** Input to `unstable_update` only. Never on a session a client sees. */
    connect?: GitProviderConnection;
    /** Input to `unstable_update` only. The key of a connection to remove. */
    disconnect?: string;
    /**
     * The id this account's browser stores were keyed on before Phase 36.
     *
     * **Present only until every browser has migrated, and then deleted.** The
     * workspace and the attempt store are named after `session.user.id`, which
     * was the Prisma adapter's uuid and is the provider's account id now — so a
     * session minted before the change carries both, and the copier uses it
     * once. `docs/MILESTONE-36.md`
     */
    legacyUserId?: string;
  }
}

/**
 * The Node-runtime half. Everything edge-incompatible belongs here and only
 * here — see `auth.config.ts` for why the split exists, and for where "an
 * account is required" is actually enforced: importing `authConfig` below
 * throws before this module's own top-level code runs if anything is missing,
 * so there is nothing to guard against here.
 *
 * The provider list is `auth.config.ts`'s, unchanged. It used to be that list
 * PLUS a magic link declared here rather than there — an email provider needs
 * an adapter for its `VerificationToken`, Auth.js throws `MissingAdapter`
 * without one, and the edge config `proxy.ts` builds from has none by design.
 * Phase 25 retired the link and Phase 36 the adapter, so **what keeps this file
 * apart now is the git-provider refresh and the developer sign-in** — the first
 * reaches the network on a schedule the edge instance must not, and the second
 * is an authentication bypass that has to be absent from a production build.
 * Whether that is still worth a second module is a fair question and not this
 * phase's; `proxy.ts` builds from `auth.config.ts` either way.
 *
 * `session: { strategy: "jwt" }` is not a detail, and since Phase 36 it is the
 * whole of it. With the default database strategy every request that reads the
 * session costs a query; the adapter used to persist users and linked accounts
 * beside that, and there is no adapter now.
 *
 * **Nothing was needed to keep a name on the session, which the scope expected
 * to be a step of its own.** Under `jwt` the session was already built from the
 * token rather than from a row — the sentence above said so — and the token is
 * seeded from the provider's profile. `read:user user:email` is requested, so
 * `name`, `email` and `image` arrive the same way they always did. The commit
 * author never went through Postgres at all.
 *
 * The consequence to remember downstream: `session.user.id` comes from the JWT,
 * so it is only as fresh as the token. That is fine for an owner check and
 * wrong for anything that needs live user state.
 */
/**
 * Signing in as anybody, in local development only.
 *
 * Declared here rather than in `auth.config.ts` because it must not exist in a
 * production build at all, and this is the module `proxy.ts` does not import.
 * It used to belong here for a second reason — it reached Prisma — and Phase 36
 * removed that one. The magic link's structural slot, taken by the thing that
 * replaced its one genuinely useful side effect: two sessions without two
 * GitHub accounts.
 *
 * **The guard is `devSignInEnabled`, and it is the whole of it.** When that is
 * false the provider is not in the list at all, so there is nothing to reach
 * rather than something that refuses. `tests/dev-sign-in.test.ts` exhausts it;
 * what no test here can reach is this one line of wiring, which is why the
 * decision lives in a module that is not stubbed.
 *
 * `authorize` returns an identity rather than writing one. It used to upsert a
 * `User` row, because a credentials sign-in creates none on its own and
 * `token.sub` would otherwise name nothing — and Phase 36 removed the table it
 * wrote to. The email is the id now: stable, per account, and already the only
 * thing this form asks for.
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

          /*
           * The email IS the identity, and no row is written for it.
           *
           * It used to upsert a `user`, which made an authentication bypass
           * depend on a database — and gave it an id that would have moved
           * again when Phase 36 removed one. The email is stable, per account,
           * and already what this form asks for. `docs/MILESTONE-36.md`
           */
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
     * it has gone stale.
     *
     * **The rules are in `git-provider/identity.ts`, not here.** This module is
     * stubbed wholesale in tests — `tests/stubs/auth.ts` — so anything with a
     * decision in it would be untestable by construction.
     */
    async jwt({ token, user, account, trigger, session }) {
      /*
       * **The provider's own id for this account, not the adapter's.**
       *
       * `token.sub` was `user.id` — a uuid the Prisma adapter minted — and both
       * browser stores are named after it. Phase 36 removes the adapter, at
       * which point Auth.js derives `sub` from the profile on its own and every
       * workspace would be looking under a name nothing wrote. Taking the
       * provider's id NOW, while both are in hand, makes that removal a no-op
       * for storage rather than a data loss. `docs/MILESTONE-36.md`
       *
       * `user.id` is the fallback because Auth.js's own types make both
       * optional, and a sign-in with neither has nothing to key on at all.
       */
      const signedInAs = account?.providerAccountId ?? user?.id;
      if (signedInAs !== undefined) token.sub = signedInAs;

      /*
       * What the stores are named after today, carried for exactly one job.
       *
       * Set only when the two differ, which is a session minted before this
       * change — so it is absent the moment somebody signs in fresh, and the
       * copier that reads it has a visible end.
       */
      if (user?.id !== undefined && user.id !== token.sub) token["legacyUserId"] = user.id;

      // `unstable_update` arrives here, and it is the only way a connection is
      // added or removed after sign-in. What it may ask for, and what it is
      // refused, is `applyConnectionUpdate`.
      if (trigger === "update") {
        token["gitProviders"] = applyConnectionUpdate(
          readConnections(token["gitProviders"]),
          session,
        );
        return token;
      }

      if (account) {
        const parsed = SignedInAccount.safeParse(account);
        const connection = parsed.success
          ? signInConnection(account.provider, parsed.data)
          : undefined;
        // Absent for SSO and for the developer sign-in, neither of which is a
        // provider. Left absent rather than marked expired: there was never a
        // credential to expire.
        if (connection) token["gitProviders"] = withConnection({}, connection);
        return token;
      }

      const connections = readConnections(token["gitProviders"]);
      if (Object.keys(connections).length === 0) return token;

      token["gitProviders"] = await refreshConnections(connections, Date.now());
      return token;
    },
    /**
     * `session` is Auth.js's CLIENT-facing shape, so a provider CREDENTIAL is
     * deliberately not on it. Nothing sends a session to the browser today —
     * there is no `SessionProvider` anywhere — but "nothing does today" is
     * exactly how a token ends up in a client bundle later, when somebody adds
     * one for an unrelated reason.
     *
     * What does cross is `summariseConnections`, which is the same set with
     * every token dropped: which provider, which host, what it can do, whether it
     * is dead. That is what a page listing your connections needs, and it is
     * safe to serialise — so the redaction is a function with a test on it
     * rather than a step somebody has to remember not to skip.
     */
    session({ session, token }) {
      if (token.sub) session.user.id = token.sub;

      // Passed through rather than acted on: the copy has to happen in a
      // browser, and this callback runs on a server.
      const legacy = token["legacyUserId"];
      if (typeof legacy === "string") session.legacyUserId = legacy;

      session.connections = summariseConnections(readConnections(token["gitProviders"]));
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
