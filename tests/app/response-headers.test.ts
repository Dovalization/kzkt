import { describe, expect, it } from "vitest";

import nextConfig from "../../next.config";

describe("the headers of every answer", () => {
  it("let only the app itself put a page in a frame", async () => {
    const rules = await nextConfig.headers?.();

    expect(rules).toContainEqual({
      source: "/:path*",
      headers: [{ key: "Content-Security-Policy", value: "frame-ancestors 'self'" }],
    });
  });
});
