import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import { buildConnectState, parseConnectState } from "@/git-provider/storage/connect-state";

/**
 * The one failure in this phase with a security consequence.
 *
 * Connecting a second Git provider is not a sign-in, so the OAuth round trip is
 * ours and so is the `state` that makes it safe. Auth.js does this for its own
 * providers and does not do it for ours — which means the CSRF defence here is
 * code somebody wrote, and code somebody wrote is code that can be wrong.
 *
 * **What a hole would cost, stated once so the tests below read as the price of
 * something.** A callback accepted without a matching state lets an attacker
 * send a victim to a URL carrying the attacker's authorization code. The
 * exchange succeeds, and the credential written into the victim's session is
 * the ATTACKER'S — so every design the victim later pushes goes to a repository
 * the attacker controls and reads.
 */

const SECRET = "a-secret-long-enough-to-be-a-real-one-0123456789";
const INTENT = { gitProvider: "gitlab", host: "git.acme.test" } as const;
const NONCE = "6f1c0f4a-0000-4000-8000-000000000000";

/**
 * A cookie this app would accept as authentic, carrying whatever is handed in.
 *
 * The signing scheme is duplicated here deliberately — see the shape test
 * below for why nothing else reaches the check it is about.
 */
const validlySigned = (payload: object): string => {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${encoded}.${createHmac("sha256", SECRET).update(encoded).digest("base64url")}`;
};

describe("a callback that belongs to this session", () => {
  it("is accepted, and yields the intent it was minted for", () => {
    const { nonce, cookie } = buildConnectState(INTENT, NONCE, SECRET);

    expect(
      parseConnectState({
        cookie: cookie,
        stateNonce: nonce,
        gitProvider: "gitlab",
        secret: SECRET,
      }),
    ).toEqual(INTENT);
  });

  it("carries the host the user asked for, not one from the URL", () => {
    // The intent travels in the cookie rather than the query, so the provider
    // never learns which server is being connected and the browser never gets a
    // chance to edit it.
    const { nonce, cookie } = buildConnectState(
      { gitProvider: "github", host: "ghe.acme.test" },
      NONCE,
      SECRET,
    );

    expect(
      parseConnectState({
        cookie: cookie,
        stateNonce: nonce,
        gitProvider: "github",
        secret: SECRET,
      })?.host,
    ).toBe("ghe.acme.test");
  });

  it("normalises the host on the way in, because it becomes half a key", () => {
    const { nonce, cookie } = buildConnectState(
      { gitProvider: "gitlab", host: "GIT.ACME.TEST" },
      NONCE,
      SECRET,
    );

    expect(
      parseConnectState({
        cookie: cookie,
        stateNonce: nonce,
        gitProvider: "gitlab",
        secret: SECRET,
      })?.host,
    ).toBe("git.acme.test");
  });
});

describe("a callback that does not", () => {
  it("is refused when the state does not match the cookie", () => {
    // The attack itself: an authorization code arriving with a state this
    // session never minted.
    const { cookie } = buildConnectState(INTENT, NONCE, SECRET);

    expect(
      parseConnectState({
        cookie: cookie,
        stateNonce: "some-other-nonce",
        gitProvider: "gitlab",
        secret: SECRET,
      }),
    ).toBeUndefined();
  });

  it("is refused when there is no state at all", () => {
    const { cookie } = buildConnectState(INTENT, NONCE, SECRET);

    expect(
      parseConnectState({
        cookie: cookie,
        stateNonce: null,
        gitProvider: "gitlab",
        secret: SECRET,
      }),
    ).toBeUndefined();
    expect(
      parseConnectState({ cookie: cookie, stateNonce: "", gitProvider: "gitlab", secret: SECRET }),
    ).toBeUndefined();
  });

  it("is refused when there is no cookie, which is the flow never having started", () => {
    expect(
      parseConnectState({
        cookie: undefined,
        stateNonce: NONCE,
        gitProvider: "gitlab",
        secret: SECRET,
      }),
    ).toBeUndefined();
    expect(
      parseConnectState({ cookie: "", stateNonce: NONCE, gitProvider: "gitlab", secret: SECRET }),
    ).toBeUndefined();
  });

  it("is refused when the cookie was signed with another secret", () => {
    // A deployment's own secret rotating, or somebody minting a cookie with a
    // key they guessed.
    const { nonce, cookie } = buildConnectState(INTENT, NONCE, SECRET);

    expect(
      parseConnectState({
        cookie: cookie,
        stateNonce: nonce,
        gitProvider: "gitlab",
        secret: "a-different-secret-entirely",
      }),
    ).toBeUndefined();
  });

  it("is refused when the intent was edited under a kept signature", () => {
    // Cookie tossing: a sibling subdomain can set a cookie on the parent domain
    // that arrives looking exactly like ours. `httpOnly` does not stop it — the
    // signature does, which is why this is signed rather than merely hidden.
    const { nonce, cookie } = buildConnectState(INTENT, NONCE, SECRET);
    const [, signature] = cookie.split(".");
    const forged = Buffer.from(
      JSON.stringify({ gitProvider: "gitlab", host: "attacker.test", nonce }),
    ).toString("base64url");

    expect(
      parseConnectState({
        cookie: `${forged}.${signature}`,
        stateNonce: nonce,
        gitProvider: "gitlab",
        secret: SECRET,
      }),
    ).toBeUndefined();
  });

  it("is refused when replayed onto a different provider's route", () => {
    // A state minted for GitLab arriving at GitHub's callback. Without this the
    // exchange would run against the wrong token endpoint with the wrong
    // client, which is a failure — but a confusing one rather than a refusal.
    const { nonce, cookie } = buildConnectState(INTENT, NONCE, SECRET);

    expect(
      parseConnectState({
        cookie: cookie,
        stateNonce: nonce,
        gitProvider: "github",
        secret: SECRET,
      }),
    ).toBeUndefined();
  });

  it("is refused when the cookie is not a signed payload at all", () => {
    // Malformed base64, malformed JSON and a missing separator are refusals
    // rather than crashes — this runs on a GET anybody can call.
    expect(
      parseConnectState({
        cookie: "not-a-cookie",
        stateNonce: NONCE,
        gitProvider: "gitlab",
        secret: SECRET,
      }),
    ).toBeUndefined();
    expect(
      parseConnectState({
        cookie: ".signature-only",
        stateNonce: NONCE,
        gitProvider: "gitlab",
        secret: SECRET,
      }),
    ).toBeUndefined();
    expect(
      parseConnectState({
        cookie: "!!!not-base64!!!.sig",
        stateNonce: NONCE,
        gitProvider: "gitlab",
        secret: SECRET,
      }),
    ).toBeUndefined();
  });

  it("is refused when the payload parses but is not an intent", () => {
    // Signed by US, validly, which is the only way to reach the shape check at
    // all — a first draft here re-used a signature from a different payload,
    // so the SIGNATURE check refused it and the test passed without the shape
    // check ever running.
    //
    // The cost of getting there is that this file knows the signing scheme.
    // That is the right trade: it makes a change to the scheme break here
    // loudly, and it is the only way to assert that a cookie we would accept as
    // authentic is still refused for saying something we cannot act on.
    expect(
      parseConnectState({
        cookie: validlySigned({ gitProvider: "bitbucket", host: "x.test", nonce: NONCE }),
        stateNonce: NONCE,
        gitProvider: "gitlab",
        secret: SECRET,
      }),
    ).toBeUndefined();
    expect(
      parseConnectState({
        cookie: validlySigned({ gitProvider: "gitlab", nonce: NONCE }),
        stateNonce: NONCE,
        gitProvider: "gitlab",
        secret: SECRET,
      }),
    ).toBeUndefined();
    expect(
      parseConnectState({
        cookie: validlySigned({
          gitProvider: "gitlab",
          host: "https://git.acme.test/x",
          nonce: NONCE,
        }),
        stateNonce: NONCE,
        gitProvider: "gitlab",
        secret: SECRET,
      }),
    ).toBeUndefined();
  });
});

describe("what the provider is told", () => {
  it("gets an opaque nonce and nothing about the intent", () => {
    // The `state` on the wire is the nonce alone. A state that carried the host
    // would put it in a URL bar, in the provider's logs, and in a referrer.
    const { nonce, cookie } = buildConnectState(INTENT, NONCE, SECRET);

    expect(nonce).toBe(NONCE);
    expect(nonce).not.toContain("acme");
    expect(cookie).not.toBe(nonce);
  });
});
