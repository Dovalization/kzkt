import { z } from "zod";

/**
 * What the app knows about its right to act on the forge as you.
 *
 * **Pure, and in its own module for a reason that is about tests rather than
 * taste.** `tests/stubs/auth.ts` replaces `@/shared/infra/auth` wholesale,
 * because the real module imports `next-auth`, which resolves `next/server`
 * through an export condition only Next's bundler sets up. Anything with rules
 * in it that lived there would be untestable by construction — so the rules
 * live here and `auth.ts` keeps only the wiring.
 *
 * Nothing here performs a refresh. It decides WHETHER one is due and folds the
 * answer back in; the fetch belongs to the module that already talks to the
 * outside.
 */

/**
 * A credential, or the reason there is not one.
 *
 * `expired` is a state rather than an absence, and the distinction is the whole
 * point: a user whose refresh token was revoked — by uninstalling the App —
 * still has an account, still has designs, and still uses most of the tool. The
 * fix is a re-authorisation prompt, not a sign-out.
 */
export const ForgeCredential = z.union([
  z.object({
    status: z.literal("active"),
    accessToken: z.string(),
    /** Epoch milliseconds. Absent for a token that does not expire. */
    expiresAt: z.number().optional(),
    refreshToken: z.string().optional(),
  }),
  z.object({ status: z.literal("expired") }),
]);
export type ForgeCredential = z.infer<typeof ForgeCredential>;

/**
 * How long before expiry a token counts as stale.
 *
 * A token that expires during the request it was fetched for is a token that
 * expired, so the window has to cover the slowest thing done with one. A minute
 * is well past a forge round trip and well short of the eight hours a GitHub
 * user-to-server token lives.
 */
export const REFRESH_WINDOW_MS = 60_000;

/**
 * Written as three refusals rather than one expression, and the middle one is
 * the reason: without it the arithmetic still gives the right answer, because
 * `undefined - 60000` is `NaN` and `NaN <= now` is false. That is correct by
 * accident, unobservable to any test, and exactly the kind of thing that stops
 * being true when somebody rearranges the comparison.
 */
export const isStale = (credential: ForgeCredential, now: number): boolean => {
  if (credential.status !== "active") return false;
  if (credential.expiresAt === undefined) return false;
  return credential.expiresAt - REFRESH_WINDOW_MS <= now;
};

/**
 * A token with no expiry never goes stale, which is not an oversight: a GitHub
 * OAuth App token has no lifetime at all, and an App that has not turned on
 * expiring user tokens issues the same. Treating absent-expiry as
 * expire-immediately would refresh on every request with nothing to refresh
 * from.
 */
export const needsRefresh = (
  credential: ForgeCredential | undefined,
  now: number,
): credential is Extract<ForgeCredential, { status: "active" }> =>
  credential !== undefined && credential.status === "active" && isStale(credential, now);

/** What a forge hands back from the token endpoint. */
export const RefreshResponse = z.object({
  access_token: z.string(),
  /** Seconds, which is what OAuth 2 says and what GitHub sends. */
  expires_in: z.number().optional(),
  refresh_token: z.string().optional(),
});
export type RefreshResponse = z.infer<typeof RefreshResponse>;

/**
 * The credential a refresh produced.
 *
 * The old refresh token is kept when the response omits one, because a rotating
 * forge sends a new one and a non-rotating forge sends none — and dropping it
 * on the second would turn a working credential into one that can never be
 * renewed again.
 */
export const refreshed = (
  previous: Extract<ForgeCredential, { status: "active" }>,
  response: RefreshResponse,
  now: number,
): ForgeCredential => ({
  status: "active",
  accessToken: response.access_token,
  ...(response.expires_in === undefined ? {} : { expiresAt: now + response.expires_in * 1000 }),
  ...((response.refresh_token ?? previous.refreshToken)
    ? { refreshToken: response.refresh_token ?? previous.refreshToken }
    : {}),
});

/** What Auth.js hands the `jwt` callback on the sign-in call, as far as this cares. */
export const SignedInAccount = z.object({
  access_token: z.string().optional(),
  expires_at: z.number().optional(),
  refresh_token: z.string().optional(),
});
export type SignedInAccount = z.infer<typeof SignedInAccount>;

/**
 * The credential a sign-in established, or nothing when the provider issued no
 * token. Nothing in the app does today, since GitHub is the only way in since
 * Phase 25 — but a provider that issues no token is a shape Auth.js supports
 * and this refuses to guess about.
 *
 * `expires_at` is SECONDS from Auth.js, matching the OAuth response it came
 * from, and every other number here is milliseconds. Converting at the one
 * boundary where the unit changes is what stops the mistake from being made
 * again at the next reader.
 */
export const credentialFrom = (account: SignedInAccount): ForgeCredential | undefined => {
  if (account.access_token === undefined) return undefined;

  return {
    status: "active",
    accessToken: account.access_token,
    ...(account.expires_at === undefined ? {} : { expiresAt: account.expires_at * 1000 }),
    ...(account.refresh_token === undefined ? {} : { refreshToken: account.refresh_token }),
  };
};

/**
 * The scopes the app asks for, and no more.
 *
 * A GitHub App's real permissions are declared on the App itself rather than
 * here — this is the user-to-server authorisation, which for an App is about
 * identity. It is written down because the alternative an OAuth App would need
 * is `repo`, which grants access to EVERY repository the user can reach, and
 * choosing not to ask for that is the reason this is an App at all.
 *
 * The App itself asks for `contents: write` and nothing more. Not
 * `administration: write`, which is what `POST /user/repos` needs and what
 * auto-provisioning a draft repository would have required: it reads at install
 * time as "can create and delete your repositories", which is the same alarming
 * prompt in a different dialog. KZKT never creates a repository — the user picks
 * one or makes one. `docs/MILESTONE-29.md`.
 */
export const FORGE_SCOPES = "read:user user:email";
