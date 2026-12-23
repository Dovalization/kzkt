import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import { parseKeptAddress, SignInReturn, toReturnAddress } from "@/git-provider/connect-return";
import {
  buildConnectState,
  buildReturnCookie,
  parseConnectState,
  parseReturnCookie,
} from "@/git-provider/storage/connect-state";
import { LocalPath } from "@/shared/utils/local-path";

/**
 * Where a connection returns to. A person follows our own link through GitHub and back, so an
 * address that left this site would send them to another one with our name on the way.
 */

const SECRET = "a-secret-long-enough-to-be-a-real-one-0123456789";

describe("an address to return to", () => {
  it.each([
    "/designs",
    "/designs/local/public/checkout",
    "/designs/github.com/acme/designs/-/checkout",
    "/designs/github.com/acme/designs/-/checkout?branch=feat%2Fx",
    "/connections",
  ])("can be %s", (address) => {
    expect(toReturnAddress(address)).toBe(address);
  });

  it.each([
    ["another site", "https://evil.test/designs"],
    ["another site with no scheme", "//evil.test/designs"],
    ["a backslash that a browser reads as a slash", "/\\evil.test"],
    ["a tab that a browser strips", "/\t/evil.test"],
    ["an encoded slash in the path", "/%2Fevil.test"],
    ["dots that resolve to another site", "/..//evil.test"],
    ["dots behind a folder", "/designs/..//evil.test"],
    ["the connect flow", "/connect/github"],
    ["the connect flow, behind dots", "/designs/../connect/github"],
    ["the connect flow, behind encoded dots", "/designs/%2e%2e/connect/github"],
    ["a relative path", "designs"],
    ["a script", "javascript:alert(1)"],
    ["nothing", ""],
    ["a very long address", `/designs/${"a".repeat(3000)}`],
  ])("cannot be %s", (_case, address) => {
    expect(toReturnAddress(address)).toBeUndefined();
  });

  it("stays on this site where its query holds the address of another one", () => {
    const address =
      "/designs/github.com/acme/designs?next=https%3A%2F%2Fevil.test%2F&back=%2F%2Fevil.test";
    const returned = toReturnAddress(address);

    expect(returned).toBe(address);
    expect(new URL(returned ?? "", "https://kzkt.example").origin).toBe("https://kzkt.example");
  });

  /** The sign-in page is the one page here that sends a person on to an address in its query. */
  it("gives the sign-in page no second address that it would follow", () => {
    const returned = toReturnAddress("/sign-in?callbackUrl=%2F%2Fevil.test") ?? "";
    const next = new URL(returned, "https://kzkt.example").searchParams.get("callbackUrl");

    expect(LocalPath.safeParse(next).success).toBe(false);
    expect(SignInReturn.safeParse(next).success).toBe(false);
  });

  it("lets a sign-in go back to a branch, and into the connect flow that it interrupted", () => {
    const branch = "/designs/github.com/acme/designs/-/checkout?branch=feat%2Fx";
    expect(SignInReturn.parse(branch)).toBe(branch);
    expect(SignInReturn.parse("/connect/github/installed")).toBe("/connect/github/installed");
    expect(SignInReturn.safeParse("/%2Fevil.test").success).toBe(false);
  });

  it.each([
    ["https://kzkt.example/designs?branch=feat%2Fx", "/designs?branch=feat%2Fx"],
    ["https://evil.test/designs", "/designs"],
    ["https://kzkt.example//evil.test", undefined],
    ["https://kzkt.example/connect/github", undefined],
    ["javascript:alert(1)", undefined],
    ["not an address", undefined],
    [undefined, undefined],
  ])("reads %s, which Auth.js kept, as %s on this site", (kept, expected) => {
    expect(parseKeptAddress(kept)).toBe(expected);
  });

  it("drops a fragment, which no server receives", () => {
    expect(toReturnAddress("/designs?branch=main#top")).toBe("/designs?branch=main");
  });
});

const signedByUs = (content: object): string => {
  const payload = Buffer.from(JSON.stringify(content)).toString("base64url");
  return `${payload}.${createHmac("sha256", SECRET).update(payload).digest("base64url")}`;
};

describe("the way back in a cookie", () => {
  const RETURN_TO = "/designs/local/ada/checkout";

  it("travels with the connection that it belongs to", () => {
    const intent = { gitProvider: "github", host: "github.com", returnTo: RETURN_TO } as const;
    const { nonce, cookie } = buildConnectState(intent, "nonce", SECRET);

    expect(
      parseConnectState({ cookie, stateNonce: nonce, gitProvider: "github", secret: SECRET }),
    ).toEqual(intent);
  });

  it("travels alone for the choice of repositories", () => {
    expect(parseReturnCookie(buildReturnCookie(RETURN_TO, SECRET), SECRET)).toBe(RETURN_TO);
  });

  it.each([
    ["is missing", undefined],
    ["was signed with another secret", buildReturnCookie(RETURN_TO, "another-secret")],
    ["was changed", `${buildReturnCookie(RETURN_TO, SECRET)}x`],
    ["leaves this site, even with our signature", signedByUs({ returnTo: "//evil.test" })],
  ])("is refused where it %s", (_case, cookie) => {
    expect(parseReturnCookie(cookie, SECRET)).toBeUndefined();
  });
});
