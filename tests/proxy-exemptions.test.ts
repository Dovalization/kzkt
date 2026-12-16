import { buildScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { isApiRoute, isExemptRoute } from "@/proxy-exemptions";

/**
 * The one piece of actual decision logic `proxy.ts` has — everything else
 * there is NextAuth/Next.js framework glue. Tested against the module
 * directly rather than through `proxy.ts` itself, which pulls in
 * `NextAuth(authConfig)` and would couple this to whatever the local `.env`
 * happens to contain.
 */
describe("isExemptRoute", () => {
  it("exempts the sign-in page", () => {
    expect(isExemptRoute("/sign-in")).toBe(true);
  });

  it("exempts the menu, which describes the product rather than doing its work", () => {
    expect(isExemptRoute("/")).toBe(true);
  });

  /**
   * The one assertion here that fixes a REACHABILITY rather than a policy: the
   * tags naming this image are well-formed whether or not it is exempt, so
   * nothing else in the suite can tell a working link preview from a 307.
   */
  it("exempts the picture a link preview shows", () => {
    expect(isExemptRoute("/opengraph-image.jpg")).toBe(true);
  });

  it.each(["/icon.svg", "/apple-icon.png"])(
    "exempts %s, the icon a browser asks for before it signs in",
    (path) => {
      expect(isExemptRoute(path)).toBe(true);
    },
  );

  it("exempts the wordmark the header draws, which a visitor sees before signing in", () => {
    expect(isExemptRoute("/brand/kzkt-wordmark-on-dark.svg")).toBe(true);
  });

  it("does not exempt the rest of public/brand/", () => {
    expect(isExemptRoute("/brand/kzkt-wordmark-on-light.svg")).toBe(false);
    expect(isExemptRoute("/brand/")).toBe(false);
  });

  it.each([
    "/designs/new",
    "/designs/import",
    "/designs/unsaved",
    "/designs/unsaved/brave-otter",
    "/designs/unsaved/a1-b2-3",
  ])("exempts %s, where a visitor's design starts or its old address redirects", (path) => {
    expect(isExemptRoute(path)).toBe(true);
  });

  it.each(["/designs/local/public", "/designs/local/public/brave-otter"])(
    "exempts %s, the store this browser shares with anybody who uses it (ADR-047)",
    (path) => {
      expect(isExemptRoute(path)).toBe(true);
    },
  );

  it.each([
    "/designs",
    "/designs/local/ada",
    "/designs/local/ada/checkout",
    "/designs/local/public/",
    "/designs/local/public/a/b",
    "/designs/local/publicx",
    "/designs/local/~public/checkout",
    "/designs/local/x/y",
    "/designs/import/x",
    "/designs/new/x",
    "/designs/newx",
    "/designs/unsaved/",
    "/designs/unsaved/a/b",
    "/designs/unsaved/..",
    "/designs/unsaved/Brave",
    "/designs/unsaved/-brave",
    "/designs/unsaved/brave--otter",
    "/designs/unsavedx",
    "/scenarios/",
    "/scenarios/checkout.fan-out/x",
    "/scenarios/..",
    "/scenarios/Checkout.fan-out",
    "/scenarios/checkout..fan-out",
    "/scenarios/.checkout",
    "/connections",
    "/playground",
    "/playground/checkout.fan-out",
  ])("still sends %s to sign-in", (path) => {
    expect(isExemptRoute(path)).toBe(false);
  });

  it.each(["/scenarios", "/scenarios/checkout.fan-out", "/scenarios/feed.read-path"])(
    "exempts %s, the scenarios, which a visitor can attempt",
    (path) => {
      expect(isExemptRoute(path)).toBe(true);
    },
  );

  it.each([...buildScenarioRegistry().keys()])(
    "exempts the scenario %s from the registry",
    (id) => {
      expect(isExemptRoute(`/scenarios/${id}`)).toBe(true);
    },
  );

  it("does not exempt anything the app actually does", () => {
    expect(isExemptRoute("/designs")).toBe(false);
    expect(isExemptRoute("/designs/abc123")).toBe(false);
    expect(isExemptRoute("/import")).toBe(false);
  });

  it("does not treat a route merely starting with the same letters as exempt", () => {
    expect(isExemptRoute("/scenarios-admin")).toBe(false);
    expect(isExemptRoute("/sign-in-review")).toBe(false);
  });
});

/**
 * Not about WHETHER to refuse — an API route still needs a session — but about
 * the shape of the refusal. A redirect to `/sign-in` is a browser-navigation
 * affordance, and an API client cannot follow one. Found by a WebSocket client
 * hanging on a 307; that socket is gone and the rule is not about it.
 */
describe("isApiRoute", () => {
  it("recognises API routes", () => {
    expect(isApiRoute("/api")).toBe(true);
    expect(isApiRoute("/api/auth/session")).toBe(true);
  });

  it("leaves page routes to the redirect", () => {
    expect(isApiRoute("/")).toBe(false);
    expect(isApiRoute("/designs/abc123")).toBe(false);
  });

  it("does not treat a route merely starting with the same letters as an API route", () => {
    expect(isApiRoute("/apixyz")).toBe(false);
  });
});
