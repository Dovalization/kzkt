import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { buildDesignFile } from "@/components/canvas/design-file";
import { readCardContent } from "@/components/menu/card-content";

/** A design file that parses, with this title and description. */
const fileWith = (title: string, description?: string): string => {
  const design = {
    ...buildSeedDesign(() => crypto.randomUUID()),
    title,
    ...(description !== undefined && { meta: { description } }),
  };
  return buildDesignFile(design, buildDefaultWorkload(design.nodes[0]?.id ?? ""));
};

const readTitle = async (text: string | undefined, fileName: string) =>
  (await readCardContent(text, fileName)).title;

describe("what a card shows of a design's file", () => {
  it("is the title in the file, without the spaces around it", async () => {
    expect(await readTitle(fileWith("Checkout, with timeouts"), "checkout")).toBe(
      "Checkout, with timeouts",
    );
    expect(await readTitle(fileWith("  Payments gateway  "), "payments")).toBe("Payments gateway");
  });

  it("is the file's name when the title is empty, and when the file cannot be read", async () => {
    expect(await readTitle(fileWith(""), "checkout")).toBe("checkout");
    expect(await readTitle(fileWith("   "), "checkout")).toBe("checkout");
    expect(await readTitle(undefined, "checkout")).toBe("checkout");
    expect(await readTitle("schema: kzkt/design@1\ntitle: [unclosed\n", "checkout")).toBe(
      "checkout",
    );
  });

  it("is the description, where the file has one with words in it", async () => {
    const described = await readCardContent(fileWith("A", " Can the cache go in front? "), "a");
    const blank = await readCardContent(fileWith("B", "  "), "b");

    expect(described.description).toBe("Can the cache go in front?");
    expect(blank.description).toBeUndefined();
  });

  it("has a design to draw only when the file can be read", async () => {
    expect((await readCardContent(fileWith("A"), "a")).design?.nodes.length).toBeGreaterThan(0);
    expect((await readCardContent("not a design", "a")).design).toBeUndefined();
  });
});
