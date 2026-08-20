import "server-only";

import { env } from "@/shared/infra/env";
import { needsRefresh, refreshed, RefreshResponse } from "@/shared/infra/forge-identity";

import type { ForgeCredential } from "@/shared/infra/forge-identity";

/**
 * The half that talks to the forge, kept apart from the half that decides.
 *
 * `server-only` is load-bearing rather than decorative. A forge token is a
 * credential, and the way one reaches a client bundle is never on purpose — it
 * is somebody adding a `SessionProvider` for an unrelated reason a year later,
 * at which point everything Auth.js puts on `session` is serialised to the
 * browser. That is why the token is on the JWT and never on the session, and
 * why importing this from a Client Component fails the build.
 */

const TOKEN_ENDPOINT = "https://github.com/login/oauth/access_token";

/**
 * A refresh, or `undefined` when the forge refused.
 *
 * Refused is not exceptional. A refresh token expires, and it is revoked the
 * moment somebody uninstalls the App — which is a thing users do, deliberately,
 * and which must not read as an error in a log nobody is watching.
 */
export async function refreshCredential(
  credential: ForgeCredential,
  now: number,
): Promise<ForgeCredential> {
  if (!needsRefresh(credential, now)) return credential;
  if (credential.refreshToken === undefined) return { status: "expired" };

  try {
    const answer = await fetch(TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        client_id: env.AUTH_GITHUB_ID,
        client_secret: env.AUTH_GITHUB_SECRET,
        grant_type: "refresh_token",
        refresh_token: credential.refreshToken,
      }),
    });

    if (!answer.ok) return { status: "expired" };

    // Parsed rather than asserted: this is outside the process, and the one
    // shape a token endpoint reliably returns on failure is a 200 carrying an
    // `error` field instead of a token.
    const parsed = RefreshResponse.safeParse(await answer.json());
    return parsed.success ? refreshed(credential, parsed.data, now) : { status: "expired" };
  } catch {
    // A network failure is not an expiry, but it cannot be told apart here and
    // the safe reading is the one that prompts rather than the one that
    // silently keeps a token that may already be dead.
    return { status: "expired" };
  }
}
