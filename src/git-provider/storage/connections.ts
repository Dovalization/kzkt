import "server-only";

import { headers } from "next/headers";
import { getToken } from "next-auth/jwt";

import { toServedConnections } from "@/git-provider/config";
import { parseConnections } from "@/git-provider/identity";
import { env } from "@/shared/infra/env";

import type { GitProviderConnection, GitProviderConnections } from "@/git-provider/identity";

/**
 * The connection set WITH its credentials, server-side only.
 *
 * `getToken` is marked "not recommended" in Auth.js v5, and the recommendation
 * is about preferring `auth()` for reading a SESSION. This is not that: the
 * credential is on the token and only on the token, so the token is what has to
 * be read. It also handles the chunked cookie, which a hand-rolled cookie read
 * would meet as `.0` and `.1` and see nothing.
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

  return toServedConnections(parseConnections(token?.["connections"]), env);
}

/** One connection by key, or nothing. The key comes from a URL, so it is data. */
export async function findConnectionByKey(
  connectionKey: string,
): Promise<GitProviderConnection | undefined> {
  return (await readCurrentConnections())[connectionKey];
}

export async function findConnectionByHost(
  host: string,
): Promise<GitProviderConnection | undefined> {
  const connections = await readCurrentConnections();
  return Object.values(connections).find((connection) => connection.host === host);
}
