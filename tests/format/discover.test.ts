import {
  claimsToBeADesign,
  DESIGN_EXTENSION,
  discoverDesigns,
  isDesignPath,
  toDesignName,
  toDesignPath,
} from "kzkt/design/format/discover";
import { parseDesignText } from "kzkt/design/format/text";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Which files in a tree are designs. FORMAT §2 and §3.
 *
 * **This file exists because the coverage was riding on a module that is gone.**
 * `git-provider/tree.ts` prefiltered a provider's tree listing by name, and its
 * test carried the only cases for the rule underneath — so when Phase 39.5 made
 * the working copy a clone and nothing listed a provider tree any more, deleting
 * the dead module would have quietly taken the name rule's tests with it. The
 * rule has three live callers (`cli/main.ts`, `workspace.ts`,
 * `repository-designs.tsx`) and now has a test of its own.
 */

describe("a path that names a design", () => {
  it("matches at any depth, and at the root", () => {
    expect(
      ["checkout.design.yaml", "systems/ingest.design.yaml", "a/b/c/deep.design.yaml"].every(
        isDesignPath,
      ),
    ).toBe(true);
  });

  it("does not match a file that merely ends in the words", () => {
    // A double extension is the whole point: `my-design.yaml` is somebody
    // else's file, and a suffix check without the dot would claim it.
    expect(["my-design.yaml", "designs.yaml", "design.yaml"].some(isDesignPath)).toBe(false);
  });

  it("does not match the extension alone, which would name the empty design", () => {
    // Its identity would be `""`, and two of them in one repository would be
    // one design. The `length >` guard is what stops that.
    expect(isDesignPath(DESIGN_EXTENSION)).toBe(false);
  });

  it("is the exact inverse of the name, which is what lets a name be a URL", () => {
    for (const name of ["checkout", "systems/ingest", "a/b/c/deep"]) {
      expect(toDesignName(toDesignPath(name))).toBe(name);
    }
  });
});

describe("whether a file claims to be ours", () => {
  const design = (body: string) => `schema: sdc/design@2\n${body}`;

  it("reads the schema line rather than the extension", () => {
    expect(claimsToBeADesign(design("title: Checkout\n"))).toBe(true);
    expect(claimsToBeADesign("title: Checkout\n")).toBe(false);
  });

  it("accepts any version, so a newer file is ours and fails later by name", () => {
    // Refusing it here would report somebody's design as a stranger's file,
    // which is the one outcome FORMAT §8 rule 2 exists to prevent.
    expect(claimsToBeADesign("schema: sdc/design@9\n")).toBe(true);
  });

  it("does not claim a version that is not a positive integer (FORMAT §2)", () => {
    expect(claimsToBeADesign("schema: kzkt/design@0\n")).toBe(false);
    expect(claimsToBeADesign("schema: kzkt/design@01\n")).toBe(false);
    expect(claimsToBeADesign("schema: kzkt/design@-1\n")).toBe(false);
  });

  it("is not fooled by the words appearing somewhere else in the file", () => {
    expect(claimsToBeADesign("title: about sdc/design@2\n")).toBe(false);
    expect(claimsToBeADesign("# schema: sdc/design@2\n")).toBe(false);
  });

  it("takes the line quoted or bare, and anywhere in the document", () => {
    expect(claimsToBeADesign('title: Checkout\nschema: "sdc/design@2"\n')).toBe(true);
    expect(claimsToBeADesign("title: Checkout\nschema: 'sdc/design@2'\n")).toBe(true);
  });
});

describe("which schema line counts (FORMAT §2)", () => {
  it("claims a top-level schema key", () => {
    expect(claimsToBeADesign("schema: kzkt/design@1\nnodes: {}\n")).toBe(true);
  });

  it("does not claim a schema key in a nested mapping", () => {
    expect(claimsToBeADesign("kind: Something\nmetadata:\n  schema: kzkt/design@1\n")).toBe(false);
  });

  it("does not claim a schema line inside another key's block of text", () => {
    expect(claimsToBeADesign("schema: other/tool@3\nnotes: |\n  schema: kzkt/design@1\n")).toBe(
      false,
    );
  });

  it("does not claim a schema key in a later YAML document", () => {
    expect(claimsToBeADesign("schema: other/tool@3\n---\nschema: kzkt/design@1\n")).toBe(false);
  });

  it("reads the first document after a start marker and a comment", () => {
    expect(claimsToBeADesign("# a design\n---\nschema: kzkt/design@1\n")).toBe(true);
  });

  it("claims a top-level schema key with a comment after it", () => {
    expect(claimsToBeADesign("schema: kzkt/design@1 # ours\nnodes: {}\n")).toBe(true);
    expect(claimsToBeADesign('schema: "kzkt/design@1" # ours\n')).toBe(true);
  });

  it("does not claim a value that runs into a hash with no space, which YAML reads as one value", () => {
    expect(claimsToBeADesign("schema: kzkt/design@1#ours\n")).toBe(false);
  });

  it("claims a committed design whose schema line has a comment, which parses", () => {
    const text = readFileSync(
      "docs/evidence/testbeds/product-audit/checkout-queued.design.yaml",
      "utf8",
    ).replace(/^schema: (\S+)$/m, "schema: $1 # a note");

    expect(text).toMatch(/^schema: kzkt\/design@1 # a note$/m);
    expect(parseDesignText(text).document.schema).toBe("kzkt/design@1");
    expect(claimsToBeADesign(text)).toBe(true);
  });
});

describe("the designs in a listing", () => {
  it("keeps the ones that claim to be ours and skips the rest in silence", () => {
    const found = discoverDesigns([
      { path: "checkout.design.yaml", text: "schema: sdc/design@2\n" },
      { path: "theirs.design.yaml", text: "schema: other/thing@1\n" },
    ]);

    expect(found.map((each) => each.designPath)).toEqual(["checkout.design.yaml"]);
  });

  it("keeps a file that claims to be ours and does not parse, because that is a broken design", () => {
    // The caller needs "not ours" and "ours and broken" to stay separate: one
    // is somebody else's file and the other is something to go fix.
    const found = discoverDesigns([
      { path: "broken.design.yaml", text: "schema: sdc/design@2\nnodes: [[[\n" },
    ]);

    expect(found.map((each) => each.designPath)).toEqual(["broken.design.yaml"]);
  });
});
