import { describe, expect, it } from "vitest";

import { buildReportUrl, toRoutePattern } from "@/shared/errors/report-url";
import { toAppError } from "@/shared/errors/to-app-error";

/** What a public report holds. The other side has the address before the person sends anything. */

const buildReport = (thrown: unknown, errorType?: string) => {
  const url = new URL(
    buildReportUrl({
      title: "Something went wrong",
      error: toAppError(thrown),
      errorType,
      reference: undefined,
      version: "abc1234",
      browser: "Firefox",
      route: toRoutePattern("/designs/github.com/acme/secret-plans/orders"),
    }),
  );
  return { url, body: url.searchParams.get("body") ?? "" };
};

describe("buildReportUrl", () => {
  it("opens a new issue of the project with our code, the type, the page, the version and the browser", () => {
    const { url, body } = buildReport(new TypeError("x is undefined"), "TypeError");

    expect(url.origin + url.pathname).toBe("https://github.com/Dovalization/kzkt/issues/new");
    expect(url.searchParams.get("title")).toBe("Something went wrong (unexpected-error)");
    expect(body).toContain("Type: TypeError");
    expect(body).toContain("Version: abc1234");
    expect(body).toContain("Browser: Firefox");
  });

  it("holds no message of the error, no answer of another side and no name", () => {
    const { url } = buildReport(
      {
        code: "HttpError",
        data: { statusCode: 503, response: "secret-answer", isFromGitProvider: true },
      },
      "Error for secret-plans",
    );
    const thrown = buildReport(new Error("No node called secret-node")).url;

    expect(url.href).toContain("503");
    for (const { href } of [url, thrown]) expect(href).not.toMatch(/secret|acme|orders/);
  });
});

describe("toRoutePattern", () => {
  it.each([
    ["/", "/"],
    ["/home", "/home"],
    ["/designs", "/designs"],
    ["/designs/new", "/designs/new"],
    ["/designs/local/public/checkout", "/designs/local/public/[name]"],
    ["/designs/local/ada/checkout", "/designs/local/[name]/[name]"],
    ["/designs/github.com/acme/designs", "/designs/[name]/[name]/[name]"],
    ["/designs/github.com/local/public", "/designs/[name]/[name]/[name]"],
    ["/scenarios/checkout.fan-out", "/scenarios/[name]"],
    ["/ada/private", "/[name]/[name]"],
  ])("reads %s as %s", (pathname, pattern) => {
    expect(toRoutePattern(pathname)).toBe(pattern);
  });
});
