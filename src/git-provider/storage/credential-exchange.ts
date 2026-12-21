import "server-only";

import { buildEndpoints, toGitProviderClient } from "@/git-provider/config";
import {
  buildRefreshedCredential,
  findRefreshDueKeys,
  shouldRefresh,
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
 * A refresh, the credential unchanged when the token endpoint could not answer,
 * `revoked` when the provider refused, `expired` when there is no refresh token,
 * or `unavailable` when the provider is not configured here.
 *
 * Unreachable is not refused. A network error, a server error or a rate limit
 * says nothing about the refresh token, so the credential stays as it was and
 * the next request tries again. Reading it as expired asked the user to
 * reconnect for an outage.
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
  if (!shouldRefresh(credential, nowMs)) return credential;
  if (credential.refreshToken === undefined) return { kind: "expired" };

  const client = toGitProviderClient(env, connection.gitProvider, connection.host);
  if (!client) return { kind: "unavailable" };

  const { refreshToken } = credential;
  const shared = sharedRefreshes.get(refreshToken);
  if (shared && nowMs - shared.startedAtMs < SHARED_REFRESH_MS) return shared.answer;

  forgetOldRefreshes(nowMs);
  const answer = exchangeRefreshToken(connection, client, nowMs);
  sharedRefreshes.set(refreshToken, { answer, startedAtMs: nowMs });
  // An answer that kept the credential spent nothing, so the next request tries again.
  void answer.then((settled) => {
    if (settled === credential) sharedRefreshes.delete(refreshToken);
  });
  return answer;
}

/**
 * How long a refresh answers every request that holds the same refresh token.
 *
 * A Git provider rotates the refresh token on use, so a second refresh with it is refused, and a
 * refusal revokes the connection. Two requests can hold it: they run at the same time, or the second
 * left the browser before the first one's new cookie arrived. Both get the first one's answer.
 * One server instance only: another instance does not see this map. ADR-051.
 */
const SHARED_REFRESH_MS = 60_000;

interface SharedRefresh {
  answer: Promise<GitProviderCredential>;
  startedAtMs: number;
}

const sharedRefreshes = new Map<string, SharedRefresh>();

const forgetOldRefreshes = (nowMs: number): void => {
  sharedRefreshes.forEach((shared, refreshToken) => {
    if (nowMs - shared.startedAtMs >= SHARED_REFRESH_MS) sharedRefreshes.delete(refreshToken);
  });
};

async function exchangeRefreshToken(
  connection: GitProviderConnection,
  client: NonNullable<ReturnType<typeof toGitProviderClient>>,
  nowMs: number,
): Promise<GitProviderCredential> {
  const { credential } = connection;
  if (credential.kind !== "active" || credential.refreshToken === undefined) return credential;

  const parsed = await postForToken(
    buildEndpoints(connection.gitProvider, connection.host).tokenUrl,
    {
      client_id: client.clientId,
      client_secret: client.clientSecret,
      grant_type: "refresh_token",
      refresh_token: credential.refreshToken,
    },
  );

  if (parsed.kind === "unreachable") return credential;
  return parsed.kind === "token"
    ? buildRefreshedCredential(credential, parsed.token, nowMs)
    : { kind: "revoked" };
}

/**
 * Every connection due for a refresh is refreshed, and only those.
 *
 * **Per connection, and it does not cascade.** A revoked GitLab token must not
 * disturb GitHub, and a design whose origin is reachable stays editable while a
 * mirror's credential is dead. That falls out of folding each answer back under
 * its own key rather than rebuilding the set.
 *
 * Sequential rather than concurrent, deliberately: this runs inside the `jwt`
 * callback on requests that find a credential due for a refresh, a user has one or two
 * connections, and a `Promise.all` here would buy microseconds in exchange for
 * a partial-failure story.
 */
export async function refreshConnections(
  connections: GitProviderConnections,
  nowMs: number,
): Promise<GitProviderConnections> {
  const refreshDueKeys = findRefreshDueKeys(connections, nowMs);
  if (refreshDueKeys.length === 0) return connections;

  return refreshDueKeys.reduce(async (pending, connectionKey) => {
    const soFar = await pending;
    const connection = soFar[connectionKey];
    if (!connection) return soFar;

    return withCredential(soFar, connectionKey, await refreshCredential(connection, nowMs));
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
  const client = toGitProviderClient(env, intent.gitProvider, intent.host);
  if (!client) return undefined;

  const parsed = await postForToken(buildEndpoints(intent.gitProvider, intent.host).tokenUrl, {
    client_id: client.clientId,
    client_secret: client.clientSecret,
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
  });

  if (parsed.kind !== "token") return undefined;

  const { token } = parsed;
  return {
    kind: "active",
    accessToken: token.access_token,
    ...(token.expires_in === undefined ? {} : { expiresAtMs: nowMs + token.expires_in * 1000 }),
    ...(token.refresh_token === undefined ? {} : { refreshToken: token.refresh_token }),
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
 *
 * A 4xx other than 429 is a refusal, as is a 200 that carries no token. A
 * network error, a 5xx and a 429 are `unreachable`: the endpoint did not judge
 * the request.
 */
type TokenAnswer =
  { kind: "token"; token: TokenResponse } | { kind: "refused" } | { kind: "unreachable" };

const TOO_MANY_REQUESTS = 429;

async function postForToken(tokenUrl: string, body: Record<string, string>): Promise<TokenAnswer> {
  try {
    const answer = await fetch(tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    });

    const isUnjudged = answer.status >= 500 || answer.status === TOO_MANY_REQUESTS;
    if (isUnjudged) return { kind: "unreachable" };
    if (!answer.ok) return { kind: "refused" };

    const parsed = TokenResponse.safeParse(await answer.json());
    return parsed.success ? { kind: "token", token: parsed.data } : { kind: "refused" };
  } catch {
    return { kind: "unreachable" };
  }
}
