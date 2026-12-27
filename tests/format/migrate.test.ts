import { DesignDocument, toDesignDocument } from "kzkt/design/format/document";
import { FormatError } from "kzkt/design/format/errors";
import {
  buildSchemaLine,
  DESIGN_SCHEMA,
  getOldestReadableVersion,
  migrateToLatest,
} from "kzkt/design/format/migrate";
import { parseDesignText, parseVersionedText, toDesignText } from "kzkt/design/format/text";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { MAXIMAL } from "./maximal";

import type { VersionedSchema } from "kzkt/design/format/migrate";

/**
 * FORMAT §8. Files in this format live in repositories that outlive
 * the build that wrote them, so these four rules are the ones that keep an old
 * file readable and stop a new one being read wrongly.
 *
 * **The chain is exercised, not merely shipped.** The synthetic schemas below
 * are the real runner over a made-up chain — `migrateToLatest` takes the
 * versioned schema as a value precisely so this is the production code path and
 * not a rehearsal of it. They reach cases the shipped chain does not have and
 * should never have: a gap, a version far in the future, two steps in a row.
 */

/** A `@1` that gained `title` at `@2`, and a `@3` two steps above it. */
const grewATitle: VersionedSchema = {
  kind: "design",
  latestSchemaVersion: 2,
  migrations: { 1: (document) => ({ ...document, title: "Untitled design" }) },
};

const twoSteps: VersionedSchema = {
  kind: "design",
  latestSchemaVersion: 3,
  migrations: {
    1: (document) => ({ ...document, stepped: ["one"] }),
    2: (document) => ({
      ...document,
      stepped: [...(document["stepped"] as string[]), "two"],
    }),
  },
};

const gapped: VersionedSchema = {
  kind: "design",
  latestSchemaVersion: 3,
  migrations: { 2: (document) => document },
};

describe("the shipped schema", () => {
  it("is at version 2, and its one step from the first of its line moves nothing", () => {
    // There is one kind, because there is one file. The line before it converts through
    // `sdc.ts`, not through this chain.
    expect(DESIGN_SCHEMA.kind).toBe("design");
    expect(DESIGN_SCHEMA.latestSchemaVersion).toBe(2);
    expect(getOldestReadableVersion(DESIGN_SCHEMA)).toBe(1);
  });

  it("ships a chain contiguous from the oldest version it can read", () => {
    // Migrations never disappear (§8.1 rule 1), so a chain is a run of steps
    // from `getOldestReadableVersion` up to `latest`. A gap would be a version that
    // parses, claims to be supported, and then cannot be carried forward.
    [DESIGN_SCHEMA, grewATitle, twoSteps].forEach((schema) => {
      const oldest = getOldestReadableVersion(schema);
      const expected = Array.from({ length: schema.latestSchemaVersion - oldest }, (_, step) =>
        String(oldest + step),
      );

      expect(Object.keys(schema.migrations).sort(), schema.kind).toEqual(expected);
    });
  });

  it("catches a gap that the contiguity check would not, at the moment it bites", () => {
    // `gapped` reads `@1` by its own arithmetic and has no step from it.
    expect(getOldestReadableVersion(gapped)).toBe(2);
    expect(() => migrateToLatest(gapped, { schema: "kzkt/design@1" })).toThrow(
      /this file is `kzkt\/design@1`; this build reads `kzkt\/design@2` and newer/,
    );
  });
});

describe("a document at an older version", () => {
  it("migrates, and says that it did", () => {
    const result = migrateToLatest(grewATitle, { schema: "kzkt/design@1", nodes: {} });

    expect(result.migratedFromSchemaVersion).toBe(1);
    expect(result.value).toEqual({
      schema: "kzkt/design@2",
      nodes: {},
      title: "Untitled design",
    });
  });

  it("runs every step of a longer chain, in order", () => {
    const result = migrateToLatest(twoSteps, { schema: "kzkt/design@1" });

    expect(result.value["stepped"]).toEqual(["one", "two"]);
    expect(result.value["schema"]).toBe("kzkt/design@3");
    expect(result.migratedFromSchemaVersion).toBe(1);
  });

  it("is not touched, and reports nothing, when it is already current", () => {
    const input = { schema: "kzkt/design@2", title: "Current" };
    const result = migrateToLatest(grewATitle, input);

    expect(result.migratedFromSchemaVersion).toBeUndefined();
    expect(result.value).toBe(input);
  });
});

describe("a version this build cannot read", () => {
  it("fails by name, saying what to do about it", () => {
    // The user is someone whose colleague upgraded first, and the failure
    // they must not get is a heap of validation issues about fields this build
    // has never heard of.
    expect(() => migrateToLatest(DESIGN_SCHEMA, { schema: "kzkt/design@3" })).toThrow(
      "schema — this file is `kzkt/design@3`; this build understands up to `kzkt/design@2`. Upgrade `kzkt`.",
    );
  });

  it("never reaches Zod, so the message stays the one about versions", () => {
    // The same file also has no `title` and no `nodes`, either of which Zod
    // would complain about first if the order were wrong.
    expect(() => parseDesignText("schema: kzkt/design@3\n")).toThrow(/understands up to/);
  });
});

describe("a version that is not a positive integer", () => {
  it.each(["kzkt/design@0", "kzkt/design@01"])("refuses %s as no schema identifier", (declared) => {
    expect(() => migrateToLatest(DESIGN_SCHEMA, { schema: declared })).toThrow(
      `schema — \`${declared}\` is not a schema identifier`,
    );
  });
});

describe("a file that is not one of ours", () => {
  it("says so when the schema line is missing", () => {
    expect(() => parseDesignText("title: no schema line\n")).toThrow(
      "schema — missing, so there is no way to know how to read this",
    );
  });

  it("says so when the schema line is not a schema identifier", () => {
    expect(() => parseDesignText("schema: v1\n")).toThrow(
      "schema — `v1` is not a schema identifier",
    );
  });

  it("says which kind it got when the file is one of ours but the wrong one", () => {
    // The case discovery cannot prevent: a registry file parses as YAML and is
    // a KZKT document, just not this one.
    expect(() => parseDesignText("schema: kzkt/component@1\n")).toThrow(
      "schema — this is a `component` document, and a `design` was expected here",
    );
  });

  it("refuses a file from before `kzkt/design@1`, whatever its kind and version", () => {
    ["sdc/design@1", "sdc/design@7", "sdc/rule@1"].forEach((line) => {
      expect(() => parseDesignText(`schema: ${line}\n`), line).toThrow(
        "schema — this file is from before kzkt/design@1, which this build cannot read",
      );
    });
  });

  it("says so when the file is not a mapping at all", () => {
    expect(() => parseDesignText("- one\n- two\n")).toThrow(
      "this file is not a mapping, so it is not a KZKT document",
    );
    expect(() => parseDesignText("")).toThrow(FormatError);
  });
});

describe("what a migrated document loses", () => {
  const AT_ONE = ["schema: kzkt/design@1", "nodes: {}", "edges: {}", ""].join("\n");

  /** The document after `grewATitle`'s one step, which declares the version it reached. */
  const AtTwo = DesignDocument.extend({ schema: z.literal("kzkt/design@2") });

  const readAtOne = () => parseVersionedText(AtTwo, grewATitle, AT_ONE);

  it("keeps its positions when it was not migrated", () => {
    const parsed = parseDesignText(toDesignText(toDesignDocument(MAXIMAL)));

    expect(parsed.migratedFromSchemaVersion).toBeUndefined();
    expect(parsed.positions?.get("title")).toBeDefined();
  });

  it("keeps them across a version that only added an optional field", () => {
    /*
     * The whole point of the identity step. `@2` is behind `latest` and still
     * describes its own file exactly, so an annotation pointing into it is
     * still true — and a rule that dropped positions on version distance alone
     * would have taken `kzkt check`'s annotations away from every file in the
     * world the day an unrelated field was added.
     */
    const addedAField: VersionedSchema = {
      kind: "design",
      latestSchemaVersion: 2,
      migrations: { 1: (document) => document },
    };
    const parsed = parseVersionedText(
      DesignDocument,
      addedAField,
      ["schema: kzkt/design@1", "title: Old but fine", "nodes: {}", "edges: {}", ""].join("\n"),
    );

    expect(parsed.migratedFromSchemaVersion).toBeUndefined();
    expect(parsed.positions?.get("title")).toEqual({ line: 2, column: 1 });
  });

  /**
   * Through the real parser with a synthetic schema, which is why
   * `parseVersionedText` is exported. FORMAT §8.4.
   */
  it("loses them the moment a migration rewrites what they described", () => {
    const parsed = readAtOne();

    expect(parsed.migratedFromSchemaVersion).toBe(1);
    expect(parsed.positions).toBeUndefined();
  });

  it("still parses, and carries what the migration gave it", () => {
    // The title `@1` did not have, put there by the step and then accepted by
    // Zod — so a migration's output is validated like any other document.
    expect(readAtOne().document.title).toBe("Untitled design");
  });
});

describe("the schema line", () => {
  it("is spelled the one way", () => {
    expect(buildSchemaLine("design", 1)).toBe("kzkt/design@1");
    expect(buildSchemaLine("design", 12)).toBe("kzkt/design@12");
  });
});
