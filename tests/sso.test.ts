import { describe, expect, it } from "vitest";

import { isEntitled, ssoConfigFrom } from "@/shared/infra/sso";

/**
 * Single sign-on: whether it exists, and who it lets in.
 *
 * Both rules live outside `auth.ts` because `tests/stubs/auth.ts` replaces that
 * module wholesale — a gate whose decision cannot be tested is a gate nobody
 * has checked, which is the same reason `dev-sign-in.ts` and `git-provider/identity.ts`
 * are their own files.
 */

const CONFIGURED = {
  SSO_ISSUER: "https://acme.example.test",
  SSO_CLIENT_ID: "client",
  SSO_CLIENT_SECRET: "secret",
};

describe("whether single sign-on exists at all", () => {
  it("is absent until a deployment configures it", () => {
    // The whole of how this stays out of an individual's way: no issuer, no
    // provider, no button, nothing to read past.
    expect(ssoConfigFrom({})).toBeUndefined();
  });

  it("is absent when configured half-way", () => {
    // A provider missing a secret is not a provider that mostly works — it is
    // one that fails at the redirect, after somebody has clicked it.
    expect(ssoConfigFrom({ ...CONFIGURED, SSO_CLIENT_SECRET: undefined })).toBeUndefined();
    expect(ssoConfigFrom({ ...CONFIGURED, SSO_ISSUER: undefined })).toBeUndefined();
    expect(ssoConfigFrom({ ...CONFIGURED, SSO_CLIENT_ID: undefined })).toBeUndefined();
  });

  it("takes the deployment's own name for it", () => {
    expect(ssoConfigFrom({ ...CONFIGURED, SSO_NAME: "Acme SSO" })?.name).toBe("Acme SSO");
  });

  it("falls back to a phrase people recognise, not to a protocol", () => {
    // "OIDC" names a specification; nobody reads it on a button and knows what
    // will happen when they press it.
    expect(ssoConfigFrom(CONFIGURED)?.name).toBe("Single sign-on");
  });
});

describe("who single sign-on lets in", () => {
  it("lets anyone the IdP issued a token for, when no group is required", () => {
    // The common deployment. The identity layer already decided by assigning
    // the application; a second gate here would be a second copy of one list.
    expect(isEntitled({ email: "alice@acme.test" }, undefined)).toBe(true);
    expect(isEntitled({}, undefined)).toBe(true);
  });

  it("admits a member of the required group", () => {
    expect(isEntitled({ groups: ["engineering", "kzkt-users"] }, "kzkt-users")).toBe(true);
  });

  it("refuses somebody in other groups", () => {
    expect(isEntitled({ groups: ["engineering"] }, "kzkt-users")).toBe(false);
  });

  it("refuses when the claim is absent, rather than passing", () => {
    // The failure a gate exists to not have: an IdP that stops sending the
    // claim — a scope removed, a mapping renamed — would otherwise turn the
    // gate off silently and nobody would notice until an audit.
    expect(isEntitled({ email: "alice@acme.test" }, "kzkt-users")).toBe(false);
    expect(isEntitled(undefined, "kzkt-users")).toBe(false);
    expect(isEntitled({ groups: "kzkt-users" }, "kzkt-users")).toBe(false);
  });
});
