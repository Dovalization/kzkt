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

  it("exempts the board that keeps nothing, and the list of its starters (ADR-042)", () => {
    expect(isExemptRoute("/playground")).toBe(true);
    expect(isExemptRoute("/playground/checkout.fan-out")).toBe(true);
    expect(isExemptRoute("/playground-admin")).toBe(false);
    expect(isExemptRoute("/playground/")).toBe(false);
    expect(isExemptRoute("/playground/x/y")).toBe(false);
    expect(isExemptRoute("/playground/../designs")).toBe(false);
    expect(isExemptRoute("/playground/..")).toBe(false);
  });

  it.each([
    "/designs/new",
    "/designs/unsaved",
    "/designs/unsaved/brave-otter",
    "/designs/unsaved/a1-b2-3",
  ])("exempts %s, where a visitor's design starts and is kept in the tab (ADR-046)", (path) => {
    expect(isExemptRoute(path)).toBe(true);
  });

  it.each([
    "/designs",
    "/designs/local/x/y",
    "/designs/import",
    "/designs/new/x",
    "/designs/newx",
    "/designs/unsaved/",
    "/designs/unsaved/a/b",
    "/designs/unsaved/..",
    "/designs/unsaved/Brave",
    "/designs/unsaved/-brave",
    "/designs/unsaved/brave--otter",
    "/designs/unsavedx",
    "/scenarios",
    "/connections",
  ])("still sends %s to sign-in", (path) => {
    expect(isExemptRoute(path)).toBe(false);
  });

  it("does not exempt anything the app actually does", () => {
    // Including scenarios, which ran unauthenticated by design until Phase 26
    // reversed it — see `ROADMAP.md`, "Reopened once, on the record".
    expect(isExemptRoute("/scenarios")).toBe(false);
    expect(isExemptRoute("/scenarios/checkout.fan-out")).toBe(false);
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
