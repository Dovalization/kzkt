import { describe, expect, it } from "vitest";

import { hasSecureSessionCookie } from "@/git-provider/storage/connections";

/**
 * A81: the session cookie's name follows the address the app answers at, the
 * way Auth.js names it, not the build. A production build on plain HTTP read
 * the `__Secure-` name, found no cookie, and showed no connection.
 */
describe("the session cookie's name", () => {
  it("follows AUTH_URL when it is set, whatever the request says", () => {
    const forwarded = new Headers({ "x-forwarded-proto": "https" });

    expect(hasSecureSessionCookie(forwarded, "http://localhost:3001")).toBe(false);
    expect(hasSecureSessionCookie(new Headers(), "https://kzkt.example")).toBe(true);
  });

  it("follows the forwarded protocol otherwise", () => {
    expect(hasSecureSessionCookie(new Headers({ "x-forwarded-proto": "http" }), undefined)).toBe(
      false,
    );
    expect(hasSecureSessionCookie(new Headers({ "x-forwarded-proto": "https" }), undefined)).toBe(
      true,
    );
  });

  it("assumes HTTPS when nothing says, as Auth.js does", () => {
    expect(hasSecureSessionCookie(new Headers(), undefined)).toBe(true);
  });
});
