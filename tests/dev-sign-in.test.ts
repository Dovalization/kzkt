import { describe, expect, it } from "vitest";

import { DeveloperEmail, developerNameFrom, devSignInEnabled } from "@/shared/infra/dev-sign-in";

import type { DevSignInEnvironment } from "@/shared/infra/dev-sign-in";

/**
 * The guard on an authentication bypass.
 *
 * It lives in its own module precisely so this file can exist —
 * `tests/stubs/auth.ts` replaces `@/shared/infra/auth` wholesale, so a decision
 * written into the provider list would be a decision nothing could reach. **A
 * bypass whose guard cannot be tested is a bypass with no guard.**
 *
 * The environments below are exhaustive rather than illustrative: three values
 * of `NODE_ENV` times three of `DEV_SIGN_IN` is nine cases, and exactly one of
 * them may be true. Writing them out costs a few lines and removes the question
 * of whether the interesting one was the one somebody forgot.
 */

const NODE_ENVS = ["development", "test", "production"] as const;
const OPT_INS = ["1", "0", undefined] as const;

const every = (): DevSignInEnvironment[] =>
  NODE_ENVS.flatMap((NODE_ENV) =>
    OPT_INS.map((DEV_SIGN_IN) => ({ NODE_ENV, DEV_SIGN_IN }) as DevSignInEnvironment),
  );

const describeEnvironment = (environment: DevSignInEnvironment) =>
  `${environment.NODE_ENV} / DEV_SIGN_IN=${environment.DEV_SIGN_IN ?? "unset"}`;

describe("when the local sign-in is armed", () => {
  it("is armed in exactly one of the nine environments", () => {
    const armed = every().filter(devSignInEnabled).map(describeEnvironment);

    expect(armed).toEqual(["development / DEV_SIGN_IN=1"]);
  });

  it("is never armed in production, whatever the opt-in says", () => {
    // The one that matters. `NODE_ENV` is inlined by Next, so in a production
    // build this branch is eliminated rather than merely not entered — but the
    // predicate has to be right for that to be worth anything.
    OPT_INS.forEach((DEV_SIGN_IN) => {
      expect(devSignInEnabled({ NODE_ENV: "production", DEV_SIGN_IN })).toBe(false);
    });
  });

  it("is not armed under `test`, where nothing needs it", () => {
    // `=== "development"` rather than `!== "production"`, departing from the
    // idiom elsewhere in the repo: for a bypass an allow-list beats a
    // deny-list, because a fourth NODE_ENV value arms a deny-list silently.
    expect(devSignInEnabled({ NODE_ENV: "test", DEV_SIGN_IN: "1" })).toBe(false);
  });

  it("is not armed by NODE_ENV alone", () => {
    // The reason the second variable exists: `NODE_ENV` is what a preview
    // deploy or a container default gets wrong. Enabling a bypass should be
    // something a person did on purpose.
    expect(devSignInEnabled({ NODE_ENV: "development" })).toBe(false);
    expect(devSignInEnabled({ NODE_ENV: "test" })).toBe(false);
  });

  it("takes only the exact opt-in, not anything truthy", () => {
    expect(devSignInEnabled({ NODE_ENV: "development", DEV_SIGN_IN: "true" })).toBe(false);
    expect(devSignInEnabled({ NODE_ENV: "development", DEV_SIGN_IN: "" })).toBe(false);
  });
});

describe("the address signed in as", () => {
  it("normalises, so one person is one account across two sessions", () => {
    // The whole point is arriving back at the SAME row. `Alice@Example.test`
    // reaching a different account from `alice@example.test` would make two
    // sessions that look like one person and are not — exactly the confusion
    // this exists to remove.
    expect(DeveloperEmail.parse("  Alice@Example.test  ")).toBe("alice@example.test");
  });

  it("refuses something that is not an address", () => {
    expect(DeveloperEmail.safeParse("alice").success).toBe(false);
    expect(DeveloperEmail.safeParse("").success).toBe(false);
  });

  it("names the account after the local part, because nobody is testing names", () => {
    expect(developerNameFrom("alice@example.test")).toBe("alice");
  });
});
