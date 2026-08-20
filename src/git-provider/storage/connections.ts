import "server-only";

import { headers } from "next/headers";
import { getToken } from "next-auth/jwt";

import { readConnections } from "@/git-provider/identity";
import { env } from "@/shared/infra/env";

import type { GitProviderConnection, GitProviderConnections } from "@/git-provider/identity";

/**
 * The connection set WITH its credentials, server-side only.
 *
 * `auth()` cannot answer this and that is deliberate: the `session` callback
 * hands out `summariseConnections`, which is the same set with every token
 * dropped, because `Session` is the shape a `SessionProvider` would serialise
 * to a browser. The redaction is the wall, and this reads around it from the
 * other side — the raw JWT, which never leaves the server.
 *
 * `getToken` is marked "not recommended" in Auth.js v5, and the recommendation
 * is about preferring `auth()` for reading a SESSION. This is not that: the
 * credential is on the token and only on the token, so the token is what has to
 * be read. It also handles the chunked-cookie case for free —
 * `docs/MILESTONE-29.5.md` notes Auth.js splits at 3936 bytes rather than
 * failing, and a hand-rolled cookie read would meet `.0`/`.1` and see nothing.
 *
 * `salt` is the cookie name, which is what `@auth/core` derives the encryption
 * key from — a mismatch decrypts nothing and returns `null`, which would read
 * as "no connections" rather than as a bug. That is why it is computed from one
 * place here and not spelled twice.
 */

/**
 * Auth.js prefixes the cookie with `__Secure-` when it believes the deployment
 * is HTTPS, and derives the encryption key from that name. Same condition it
 * uses, because a name computed differently decrypts nothing.
 */
const hasSecurePrefix = env.NODE_ENV === "production";

const COOKIE_NAME = hasSecurePrefix ? "__Secure-authjs.session-token" : "authjs.session-token";

export async function currentConnections(): Promise<GitProviderConnections> {
  const token = await getToken({
    req: { headers: await headers() },
    // Non-null through a fallback: `auth.config.ts` throws at import when it is
    // missing, and every server path that reaches here has imported it.
    secret: env.AUTH_SECRET ?? "",
    salt: COOKIE_NAME,
    cookieName: COOKIE_NAME,
    secureCookie: hasSecurePrefix,
  });

  return readConnections(token?.["gitProviders"]);
}

/** One connection by key, or nothing. The key comes from a URL, so it is data. */
export async function connectionByKey(key: string): Promise<GitProviderConnection | undefined> {
  return (await currentConnections())[key];
}
