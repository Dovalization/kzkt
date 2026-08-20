import { describe, expect, it } from "vitest";

import {
  credentialFrom,
  FORGE_SCOPES,
  ForgeCredential,
  needsRefresh,
  REFRESH_WINDOW_MS,
  refreshed,
} from "@/shared/infra/forge-identity";

/**
 * The rules behind the app's right to act on the forge as you.
 *
 * They are in their own module precisely so that they can be tested at all —
 * `tests/stubs/auth.ts` replaces `@/shared/infra/auth` wholesale, so a decision
 * written into the `jwt` callback would be a decision nothing could reach.
 */

const NOW = 1_700_000_000_000;

type Active = Extract<ForgeCredential, { status: "active" }>;

const active = (over: Partial<Active> = {}): Active => {
  const parsed = ForgeCredential.parse({
    status: "active",
    accessToken: "gho_first",
    expiresAt: NOW + 3_600_000,
    refreshToken: "ghr_first",
    ...over,
  });
  if (parsed.status !== "active") throw new Error("built an expired credential");
  return parsed;
};

describe("when a credential is due for refresh", () => {
  it("is not, while it has time left", () => {
    expect(needsRefresh(active(), NOW)).toBe(false);
  });

  it("is, once it is inside the window", () => {
    // A token that expires DURING the request it was fetched for is a token
    // that expired, so the window has to cover the slowest forge round trip.
    expect(needsRefresh(active({ expiresAt: NOW + REFRESH_WINDOW_MS - 1 }), NOW)).toBe(true);
  });

  it("is, once it has already gone", () => {
    expect(needsRefresh(active({ expiresAt: NOW - 1 }), NOW)).toBe(true);
  });

  /**
   * Pins the behaviour, and deliberately cannot pin the guard that states it:
   * removing `expiresAt !== undefined` leaves this passing, because
   * `undefined - 60000` is `NaN` and `NaN <= now` is false. Checked by
   * mutation, which is how the accident was found — `isStale` is three
   * refusals now rather than one expression that is right by luck.
   */
  it("never is, for a token with no expiry at all", () => {
    // Absent expiry is not "expire immediately". A GitHub OAuth App token has
    // no lifetime, and an App without expiring user tokens issues the same —
    // treating those as stale would refresh on every request with nothing to
    // refresh from.
    const forever = ForgeCredential.parse({ status: "active", accessToken: "gho_forever" });
    expect(needsRefresh(forever, NOW + 10 ** 12)).toBe(false);
  });

  it("never is, for one already known to be dead", () => {
    expect(needsRefresh({ status: "expired" }, NOW)).toBe(false);
  });

  it("never is, when there is no credential", () => {
    expect(needsRefresh(undefined, NOW)).toBe(false);
  });
});

describe("what a refresh produces", () => {
  it("takes the new token, and dates it from now rather than from the old expiry", () => {
    const next = refreshed(
      active({ expiresAt: NOW - 1 }),
      { access_token: "gho_second", expires_in: 28_800, refresh_token: "ghr_second" },
      NOW,
    );

    expect(next).toEqual({
      status: "active",
      accessToken: "gho_second",
      expiresAt: NOW + 28_800_000,
      refreshToken: "ghr_second",
    });
  });

  it("keeps the old refresh token when the forge sends no new one", () => {
    // A rotating forge sends a new one; a non-rotating forge sends none.
    // Dropping it on the second turns a working credential into one that can
    // never be renewed again.
    const next = refreshed(active(), { access_token: "gho_second" }, NOW);

    expect(next).toEqual({
      status: "active",
      accessToken: "gho_second",
      refreshToken: "ghr_first",
    });
  });

  it("carries no expiry when the forge states none", () => {
    expect(refreshed(active(), { access_token: "gho_second" }, NOW)).not.toHaveProperty(
      "expiresAt",
    );
  });
});

describe("the credential a sign-in establishes", () => {
  it("converts the expiry from seconds, which is the one place the unit changes", () => {
    // Auth.js hands `expires_at` in SECONDS, matching the OAuth response it
    // came from, and every other number here is milliseconds.
    const credential = credentialFrom({
      access_token: "gho_first",
      expires_at: NOW / 1000 + 28_800,
      refresh_token: "ghr_first",
    });

    expect(credential).toEqual({
      status: "active",
      accessToken: "gho_first",
      expiresAt: NOW + 28_800_000,
      refreshToken: "ghr_first",
    });
  });

  it("is nothing at all when the provider issued no token", () => {
    // The magic link issues none, and its user has an account with no forge
    // identity — which is absence rather than expiry, and reads differently.
    expect(credentialFrom({})).toBeUndefined();
  });

  it("round-trips through the schema, because it lives in a cookie", () => {
    const credential = credentialFrom({ access_token: "gho_first", expires_at: 1_700_000_000 });
    expect(ForgeCredential.parse(JSON.parse(JSON.stringify(credential)))).toEqual(credential);
  });

  it("refuses a shape that is not a credential, which is what a stale cookie is", () => {
    expect(ForgeCredential.safeParse({ status: "active" }).success).toBe(false);
    expect(ForgeCredential.safeParse(undefined).success).toBe(false);
  });
});

describe("what the app asks a user for", () => {
  it("asks for identity and nothing that touches a repository", () => {
    // The whole reason this is a GitHub App: an OAuth App would need `repo`,
    // which grants every repository the user can reach. What the App may do to
    // a repository is granted per-repository at installation instead.
    expect(FORGE_SCOPES).not.toMatch(/\brepo\b/);
    expect([...FORGE_SCOPES.split(" ")].sort()).toEqual(["read:user", "user:email"]);
  });
});
