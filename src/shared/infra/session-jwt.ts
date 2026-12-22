import "server-only";

import { findClientHost, toServedConnections } from "@/git-provider/config";
import {
  applyConnectionUpdate,
  buildSignInConnection,
  GitProvider,
  parseConnections,
  SignedInAccount,
  toKeptConnections,
  withConnection,
} from "@/git-provider/identity";
import { refreshConnections } from "@/git-provider/storage/credential-exchange";
import { toAccountLogin, toGitHubLogin } from "@/shared/infra/account-login";
import { env } from "@/shared/infra/env";
import { readSessionToken } from "@/shared/infra/session-token";

import type { GitProviderConnections } from "@/git-provider/identity";
import type { NextAuthConfig } from "next-auth";

type JwtCallback = NonNullable<NonNullable<NextAuthConfig["callbacks"]>["jwt"]>;

/** A sign-in through a Git provider happens at the host of its client. */
const toSignInHost = (authProviderId: string): string => {
  const gitProvider = GitProvider.safeParse(authProviderId);
  return gitProvider.success ? findClientHost(env, gitProvider.data) : "";
};

/**
 * The connections that a new sign-in keeps. Auth.js starts it with an empty token, so they come from
 * the session that the browser still sends.
 *
 * **Only for the account that added them.** Another person can sign in on the same browser, and a
 * kept connection would give them the first person's repositories. The account id is unique to one
 * way of signing in, so both must match. A session that does not say how it began keeps nothing.
 */
const readKeptConnections = async (
  authProviderId: string,
  accountId: string | undefined,
): Promise<GitProviderConnections> => {
  const before = await readSessionToken().catch(() => null);
  const isSameAccount =
    accountId !== undefined &&
    before?.sub === accountId &&
    before["authProviderId"] === authProviderId;
  if (!isSameAccount) return {};
  return toKeptConnections(toServedConnections(parseConnections(before["connections"]), env));
};

type ConnectionUpdate = (connections: GitProviderConnections) => Promise<GitProviderConnections>;

/**
 * The one place a provider credential enters the session and stays fresh.
 *
 * `account` is present only on the sign-in call, the one moment the provider hands over a token.
 * After that, the job is to refresh a credential that is due, and only where the new cookie reaches
 * the browser. ADR-051.
 */
const buildJwtCallback =
  (updateConnections: ConnectionUpdate): JwtCallback =>
  async ({ token, user, account, profile, trigger, session }) => {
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
      const updated = applyConnectionUpdate(parseConnections(token["connections"]), session);
      token["connections"] = toServedConnections(updated, env);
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
        ? buildSignInConnection(account.provider, parsed.data, toSignInHost(account.provider))
        : undefined;
      const kept = await readKeptConnections(account.provider, token.sub);
      token["authProviderId"] = account.provider;
      // SSO and the developer sign-in bring no connection, because neither is a Git provider.
      token["connections"] = connection ? withConnection(kept, connection) : kept;
      return token;
    }

    const connections = toServedConnections(parseConnections(token["connections"]), env);
    token["connections"] =
      Object.keys(connections).length === 0 ? connections : await updateConnections(connections);
    return token;
  };

/** For the session endpoint, whose handler writes the new cookie back. */
export const refreshingJwtCallback = buildJwtCallback((connections) =>
  refreshConnections(connections, Date.now()),
);

/** For every other read of the session, where Auth.js drops the new cookie. */
export const readingJwtCallback = buildJwtCallback((connections) => Promise.resolve(connections));
