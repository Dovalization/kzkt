import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  buildNewRepositoryUrl,
  TEMPLATE_FOLDER_URL,
  TEMPLATE_WORKFLOW_URL,
} from "@/git-provider/template";

const repositoryRoot = join(import.meta.dirname, "..", "..");
const pathOnMain = (url: string): string => url.replace(/^.*\/(?:blob|tree)\/main\//, "");

describe("the link that creates a designs repository", () => {
  it("opens the plain form on github.com, with no template", () => {
    const url = new URL(buildNewRepositoryUrl("github.com"));

    expect(url.host).toBe("github.com");
    expect(url.pathname).toBe("/new");
    expect(url.searchParams.get("name")).toBe("kzkt-designs");
    expect(url.searchParams.has("template_owner")).toBe(false);
    expect(url.searchParams.has("template_name")).toBe(false);
  });

  it("opens the form of a self-hosted host on its own domain", () => {
    const url = new URL(buildNewRepositoryUrl("github.example.com"));

    expect(url.host).toBe("github.example.com");
    expect(url.pathname).toBe("/new");
  });

  it.each([TEMPLATE_WORKFLOW_URL, TEMPLATE_FOLDER_URL])(
    "links to a path that exists: %s",
    (url) => {
      expect(existsSync(join(repositoryRoot, pathOnMain(url)))).toBe(true);
    },
  );
});
