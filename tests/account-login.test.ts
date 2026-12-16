import { describe, expect, it } from "vitest";

import { toAccountLogin, toGitHubLogin } from "@/shared/infra/account-login";

/**
 * The login that names an account's "My local designs" in its address (ADR-047). Its own module,
 * because `tests/stubs/auth.ts` replaces `auth.ts` wholesale.
 */

const signIn = { profile: undefined, email: undefined, accountId: "4211337" };

describe("the login of an account", () => {
  it("is the GitHub login, in lower case", () => {
    expect(
      toAccountLogin({ ...signIn, authProviderId: "github", profile: { login: "Ada-Lovelace" } }),
    ).toBe("ada-lovelace");
  });

  it("is the preferred username for single sign-on, or the name part of its email", () => {
    const preferred = { preferred_username: "ada.lovelace", email: "ada@example.com" };
    expect(toAccountLogin({ ...signIn, authProviderId: "sso", profile: preferred })).toBe(
      "ada-lovelace",
    );
    expect(
      toAccountLogin({ ...signIn, authProviderId: "sso", profile: { email: "ada@example.com" } }),
    ).toBe("ada");
  });

  it("is the developer name for the developer sign-in", () => {
    expect(
      toAccountLogin({ ...signIn, authProviderId: "dev", email: "grace_hopper@example.com" }),
    ).toBe("grace-hopper");
  });

  it("is the account id when the sign-in says no login", () => {
    expect(toAccountLogin({ ...signIn, authProviderId: "sso", profile: {} })).toBe("4211337");
    expect(toAccountLogin({ ...signIn, authProviderId: "github", profile: { login: "" } })).toBe(
      "4211337",
    );
    expect(toAccountLogin({ ...signIn, authProviderId: "sso", profile: {}, accountId: "~~" })).toBe(
      "account",
    );
  });
});

describe("the GitHub login of a sign-in", () => {
  it("is the login in GitHub's own case, for a GitHub sign-in", () => {
    expect(
      toGitHubLogin({ ...signIn, authProviderId: "github", profile: { login: "Ada-Lovelace" } }),
    ).toBe("Ada-Lovelace");
  });

  it("is absent for any other sign-in, and for a profile with no login", () => {
    expect(
      toGitHubLogin({ ...signIn, authProviderId: "sso", profile: { login: "Ada-Lovelace" } }),
    ).toBeUndefined();
    expect(toGitHubLogin({ ...signIn, authProviderId: "github", profile: {} })).toBeUndefined();
  });
});
