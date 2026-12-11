import "server-only";

import { buildEndpoints, toGitProviderClient } from "@/git-provider/config";
import {
  buildRefreshedCredential,
  findStaleKeys,
  needsRefresh,
  TokenResponse,
  withCredential,
} from "@/git-provider/identity";
import { env } from "@/shared/infra/env";

import type {
  GitProviderConnection,
  GitProviderConnections,
  GitProviderCredential,
} from "@/git-provider/identity";
import type { ConnectIntent } from "@/git-provider/storage/connect-state";

/**
 * The half that talks to the provider, kept apart from the half that decides.
 *
 * `server-only` is load-bearing rather than decorative. A Git provider token is a
 * credential, and the way one reaches a client bundle is never on purpose — it
 * is somebody adding a `SessionProvider` for an unrelated reason a year later,
 * at which point everything Auth.js puts on `session` is serialised to the
 * browser. That is why the token is on the JWT and never on the session, and
 * why importing this from a Client Component fails the build.
 */

/**
 * A refresh, or `undefined` when the provider refused.
 *
 * Refused is not exceptional. A refresh token expires, and it is revoked the
 * moment somebody uninstalls the App — which is a thing users do, deliberately,
 * and which must not read as an error in a log nobody is watching.
 */
export async function refreshCredential(
  connection: GitProviderConnection,
  nowMs: number,
): Promise<GitProviderCredential> {
  const { credential } = connection;
  if (!needsRefresh(credential, nowMs)) return credential;
  if (credential.refreshToken === undefined) return { status: "expired" };

  const client = toGitProviderClient(env, connection.gitProvider);
  // A connection whose provider is no longer configured cannot be renewed and
  // cannot be told that from a revoked one. Expired is the reading that
  // prompts, which is the right end to fail towards.
  if (!client) return { status: "expired" };

  const parsed = await postForToken(
    buildEndpoints(connection.gitProvider, connection.host).tokenUrl,
    {
      client_id: client.clientId,
      client_secret: client.clientSecret,
      grant_type: "refresh_token",
      refresh_token: credential.refreshToken,
    },
  );

  return parsed ? buildRefreshedCredential(credential, parsed, nowMs) : { status: "expired" };
}

/**
 * Every stale connection renewed, and only the stale ones.
 *
 * **Per connection, and it does not cascade.** A revoked GitLab token must not
 * disturb GitHub, and a design whose origin is reachable stays editable while a
 * mirror's credential is dead. That falls out of folding each answer back under
 * its own key rather than rebuilding the set.
 *
 * Sequential rather than concurrent, deliberately: this runs inside the `jwt`
 * callback on requests that find something stale, a user has one or two
 * connections, and a `Promise.all` here would buy microseconds in exchange for
 * a partial-failure story.
 */
export async function refreshConnections(
  connections: GitProviderConnections,
  nowMs: number,
): Promise<GitProviderConnections> {
  const stale = findStaleKeys(connections, nowMs);
  if (stale.length === 0) return connections;

  return stale.reduce(async (pending, key) => {
    const soFar = await pending;
    const connection = soFar[key];
    if (!connection) return soFar;

    return withCredential(soFar, key, await refreshCredential(connection, nowMs));
  }, Promise.resolve(connections));
}

/**
 * The authorization code exchanged for a credential, or nothing.
 *
 * Nothing covers every way this fails — a replayed code, a code minted for
 * another client, a provider that is down — because none of them changes what the
 * caller does about it, and telling them apart in a redirect's query string
 * would be telling an attacker too.
 */
export async function exchangeCode(
  intent: ConnectIntent,
  code: string,
  redirectUri: string,
  nowMs: number,
): Promise<GitProviderCredential | undefined> {
  const client = toGitProviderClient(env, intent.gitProvider);
  if (!client) return undefined;

  const parsed = await postForToken(buildEndpoints(intent.gitProvider, intent.host).tokenUrl, {
    client_id: client.clientId,
    client_secret: client.clientSecret,
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
  });

  if (!parsed) return undefined;

  return {
    status: "active",
    accessToken: parsed.access_token,
    ...(parsed.expires_in === undefined ? {} : { expiresAtMs: nowMs + parsed.expires_in * 1000 }),
    ...(parsed.refresh_token === undefined ? {} : { refreshToken: parsed.refresh_token }),
  };
}

/**
 * The one request both flows make, since a token endpoint answers a refresh and
 * an exchange the same way.
 *
 * Parsed rather than asserted: this is outside the process, and the one shape a
 * token endpoint reliably returns on failure is a 200 carrying an `error` field
 * instead of a token. `Accept: application/json` is what stops GitHub answering
 * in form encoding, which it still does by default.
 */
async function postForToken(
  tokenUrl: string,
  body: Record<string, string>,
): Promise<TokenResponse | undefined> {
  try {
    const answer = await fetch(tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    });

    if (!answer.ok) return undefined;

    const parsed = TokenResponse.safeParse(await answer.json());
    return parsed.success ? parsed.data : undefined;
  } catch {
    // A network failure is not an expiry, but it cannot be told apart here and
    // the safe reading is the one that prompts rather than the one that
    // silently keeps a token that may already be dead.
    return undefined;
  }
}
