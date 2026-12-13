import "server-only";

import { headers } from "next/headers";
import { getToken } from "next-auth/jwt";

import { parseConnections } from "@/git-provider/identity";
import { env } from "@/shared/infra/env";

import type { GitProviderConnection, GitProviderConnections } from "@/git-provider/identity";

/**
 * The connection set WITH its credentials, server-side only.
 *
 * `auth()` cannot answer this and that is deliberate: the `session` callback
 * hands out `buildPublicConnections`, which is the same set with every token
 * dropped, because `Session` is the shape a `SessionProvider` would serialise
 * to a browser. The redaction is the wall, and this reads around it from the
 * other side — the raw JWT, which never leaves the server.
 *
 * `getToken` is marked "not recommended" in Auth.js v5, and the recommendation
 * is about preferring `auth()` for reading a SESSION. This is not that: the
 * credential is on the token and only on the token, so the token is what has to
 * be read. It also handles the chunked-cookie case for free —
 * Phase 29.5 notes Auth.js splits at 3936 bytes rather than
 * failing, and a hand-rolled cookie read would meet `.0`/`.1` and see nothing.
 *
 * `salt` is the cookie name, which is what `@auth/core` derives the encryption
 * key from — a mismatch decrypts nothing and returns `null`, which would read
 * as "no connections" rather than as a bug. That is why it is computed from one
 * place here and not spelled twice.
 */

/**
 * Whether Auth.js wrote the session cookie with the `__Secure-` prefix.
 *
 * It decides from the address the app answers at, not from the build:
 * `AUTH_URL` when it is set, and the request's forwarded protocol otherwise,
 * with HTTPS assumed when neither says (`createActionURL` in `@auth/core`).
 * The same rule, because a name computed differently decrypts nothing. The
 * condition was `NODE_ENV === "production"` until phase 53, and a production
 * build on plain HTTP then read no connection at all (A81).
 */
export const hasSecureSessionCookie = (
  requestHeaders: Headers,
  authUrl: string | undefined = env.AUTH_URL,
): boolean =>
  authUrl === undefined
    ? (requestHeaders.get("x-forwarded-proto") ?? "https") === "https"
    : new URL(authUrl).protocol === "https:";

const getCookieName = (isSecure: boolean): string =>
  isSecure ? "__Secure-authjs.session-token" : "authjs.session-token";

export async function readCurrentConnections(): Promise<GitProviderConnections> {
  const requestHeaders = await headers();
  const isSecure = hasSecureSessionCookie(requestHeaders);
  const token = await getToken({
    req: { headers: requestHeaders },
    // Non-null through a fallback: `auth.config.ts` throws at import when it is
    // missing, and every server path that reaches here has imported it.
    secret: env.AUTH_SECRET ?? "",
    salt: getCookieName(isSecure),
    cookieName: getCookieName(isSecure),
    secureCookie: isSecure,
  });

  return parseConnections(token?.["connections"]);
}

/** One connection by key, or nothing. The key comes from a URL, so it is data. */
export async function findConnectionByKey(
  connectionKey: string,
): Promise<GitProviderConnection | undefined> {
  return (await readCurrentConnections())[connectionKey];
}

/**
 * One connection by HOST, which is what a route carries since Phase 38.
 *
 * `/designs/repositories/github.com/owner/repo` names the server rather than
 * the provider, because `github/github.com` is one fact written as two
 * segments — and the address that results is the repository's own URL minus
 * the scheme. The provider comes back from the connection.
 *
 * **A host serves one provider**, so this is a lookup rather than a choice.
 * `buildConnectionKey` keys on both because two connections can be the same provider
 * on different servers; nothing makes two providers answer at one hostname.
 *
 * The host arrives from a URL, so it is data: `GitProviderHost` has already
 * normalised it in `parseDesignAddress` or the git proxy, and comparing normalised to
 * normalised is what stops `GitHub.com` missing a connection that exists.
 */
export async function findConnectionByHost(
  host: string,
): Promise<GitProviderConnection | undefined> {
  const connections = await readCurrentConnections();
  return Object.values(connections).find((connection) => connection.host === host);
}
