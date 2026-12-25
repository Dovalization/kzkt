import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PageFooter } from "@/components/ui/page-footer";
import { buildVersionMetadata, formatShortSha } from "@/shared/lib/version";

describe("the foot of the start page", () => {
  it("shows the first seven characters of the commit", () => {
    render(<PageFooter commitSha="0d17ea93c5e1f0a8b2d4e6f7a9b1c3d5e7f90123" />);

    expect(screen.getByRole("contentinfo")).toHaveTextContent(/Version 0d17ea9$/);
  });

  it("shows no version when the build has no commit, and never the word undefined", () => {
    render(<PageFooter commitSha={undefined} />);

    expect(screen.getByRole("contentinfo")).not.toHaveTextContent(/Version|undefined/);
  });

  it("links to the method, its error table and the source, each in a new tab", () => {
    render(<PageFooter commitSha={undefined} />);
    const links = within(
      screen.getByRole("navigation", { name: "The method and the source" }),
    ).getAllByRole("link");

    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      [
        "How the figures are worked out",
        "https://github.com/Dovalization/kzkt/blob/main/docs/reference/MODEL.md",
      ],
      [
        "How far off they can be",
        "https://github.com/Dovalization/kzkt/blob/main/docs/reference/MODEL.md#92-the-error-table",
      ],
      ["Source code", "https://github.com/Dovalization/kzkt"],
    ]);
    links.forEach((link) => {
      expect(link).toHaveAttribute("target", "_blank");
    });
  });

  it("puts the same seven characters in the version meta tag, or no tag at all", () => {
    expect(buildVersionMetadata("0d17ea93c5e1f0a8")).toEqual({ other: { version: "0d17ea9" } });
    expect(buildVersionMetadata(undefined)).toEqual({});
  });

  it("keeps a short commit whole", () => {
    expect(formatShortSha("abc")).toBe("abc");
  });
});
