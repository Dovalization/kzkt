import { describe, expect, it } from "vitest";

import { isExemptRoute } from "@/proxy-exemptions";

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

  it("exempts the scenario picker and individual scenarios", () => {
    expect(isExemptRoute("/scenarios")).toBe(true);
    expect(isExemptRoute("/scenarios/checkout-fanout")).toBe(true);
  });

  it("does not exempt the menu, designs, or import", () => {
    expect(isExemptRoute("/")).toBe(false);
    expect(isExemptRoute("/designs")).toBe(false);
    expect(isExemptRoute("/designs/abc123")).toBe(false);
    expect(isExemptRoute("/import")).toBe(false);
  });

  it("does not treat a route merely starting with the same letters as exempt", () => {
    expect(isExemptRoute("/scenarios-admin")).toBe(false);
    expect(isExemptRoute("/sign-in-review")).toBe(false);
  });
});
