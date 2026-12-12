import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { VersionFooter } from "@/components/ui/version-footer";
import { buildVersionMetadata, formatShortSha } from "@/shared/lib/version";

describe("the version of a deployment", () => {
  it("shows the first seven characters of the commit in the footer", () => {
    render(<VersionFooter commitSha="0d17ea93c5e1f0a8b2d4e6f7a9b1c3d5e7f90123" />);

    expect(screen.getByRole("contentinfo").textContent).toBe("Version 0d17ea9");
  });

  it("shows nothing when the build has no commit, and never the word undefined", () => {
    const { container } = render(<VersionFooter commitSha={undefined} />);

    expect(container.textContent).toBe("");
    expect(screen.queryByRole("contentinfo")).toBeNull();
  });

  it("puts the same seven characters in the version meta tag, or no tag at all", () => {
    expect(buildVersionMetadata("0d17ea93c5e1f0a8")).toEqual({ other: { version: "0d17ea9" } });
    expect(buildVersionMetadata(undefined)).toEqual({});
  });

  it("keeps a short commit whole", () => {
    expect(formatShortSha("abc")).toBe("abc");
  });
});
