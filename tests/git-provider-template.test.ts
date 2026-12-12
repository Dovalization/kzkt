import { describe, expect, it } from "vitest";

import { buildNewRepositoryUrl } from "@/git-provider/template";

/*
 * A template on github.com is not visible from a GitHub Enterprise Server, so a
 * link that names it there fails. The flag that decided this was the caller's,
 * and the caller passed `true`.
 */
describe("the link that creates a designs repository", () => {
  it("names the template on github.com", () => {
    const url = new URL(buildNewRepositoryUrl("github.com"));

    expect(url.searchParams.get("template_name")).toBe("designs-starter");
  });

  it("names no template on a self-hosted host", () => {
    const url = new URL(buildNewRepositoryUrl("github.example.com"));

    expect(url.host).toBe("github.example.com");
    expect(url.searchParams.has("template_owner")).toBe(false);
    expect(url.searchParams.has("template_name")).toBe(false);
  });
});
