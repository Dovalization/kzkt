import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { buildDesignFile } from "@/components/canvas/design-file";
import { toDesignTitle } from "@/components/menu/design-title";

/** A design file that parses, with this title. */
const fileTitled = (title: string): string => {
  const design = { ...buildSeedDesign(() => crypto.randomUUID()), title };
  return buildDesignFile(design, buildDefaultWorkload(design.nodes[0]?.id ?? ""));
};

describe("what the menu calls a design", () => {
  it("is the title in the file", async () => {
    expect(await toDesignTitle(fileTitled("Checkout, with timeouts"), "checkout")).toBe(
      "Checkout, with timeouts",
    );
  });

  it("drops the spaces around a title", async () => {
    expect(await toDesignTitle(fileTitled("  Payments gateway  "), "payments")).toBe(
      "Payments gateway",
    );
  });

  it("is the file's name when the title is empty", async () => {
    expect(await toDesignTitle(fileTitled(""), "checkout")).toBe("checkout");
    expect(await toDesignTitle(fileTitled("   "), "checkout")).toBe("checkout");
  });

  it("is the file's name when the file cannot be read", async () => {
    expect(await toDesignTitle(undefined, "checkout")).toBe("checkout");
  });

  it("is the file's name when the file does not parse", async () => {
    expect(await toDesignTitle("schema: kzkt/design@1\ntitle: [unclosed\n", "checkout")).toBe(
      "checkout",
    );
  });
});
