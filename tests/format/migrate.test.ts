import { DesignDocument, toDesignDocument } from "kzkt/design/format/document";
import { FormatError } from "kzkt/design/format/errors";
import {
  DESIGN_SCHEMA,
  LAYOUT_SCHEMA,
  migrateToLatest,
  oldestReadable,
  schemaLine,
  WORKLOAD_SCHEMA,
} from "kzkt/design/format/migrate";
import { parseDesignText, parseVersionedText, toDesignText } from "kzkt/design/format/text";
import { describe, expect, it } from "vitest";

import { MAXIMAL } from "./maximal";

import type { VersionedSchema } from "kzkt/design/format/migrate";

/**
 * `docs/FORMAT.md` §8. Files in this format live in repositories that outlive
 * the build that wrote them, so these four rules are the ones that keep an old
 * file readable and stop a new one being read wrongly.
 *
 * **The chain is exercised, not merely shipped.** Every real schema is at `@1`
 * and needs no migration, so the machinery would otherwise be first run on the
 * day it first matters — which is the day it must not be wrong. The synthetic
 * schemas below are the real runner over a made-up chain: `migrateToLatest`
 * takes the versioned schema as a value precisely so this is the production
 * code path and not a rehearsal of it.
 */

const FILE = "design.yaml";

/** A `@0` that gained `title` at `@1`, and a `@3` two steps above it. */
const grewATitle: VersionedSchema = {
  kind: "design",
  latest: 1,
  migrations: { 0: (document) => ({ ...document, title: "Untitled design" }) },
};

const twoSteps: VersionedSchema = {
  kind: "design",
  latest: 3,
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
  latest: 3,
  migrations: { 2: (document) => document },
};

describe("the shipped schemas", () => {
  it("are all at version 1, with nothing to migrate yet", () => {
    [DESIGN_SCHEMA, LAYOUT_SCHEMA, WORKLOAD_SCHEMA].forEach((schema) => {
      expect(schema.latest, schema.kind).toBe(1);
      expect(Object.keys(schema.migrations), schema.kind).toEqual([]);
    });
  });

  it("ship a chain contiguous from the oldest version they can read", () => {
    // Migrations never disappear (§8.1 rule 1), so a chain is a run of steps
    // from `oldestReadable` up to `latest`. A gap would be a version that
    // parses, claims to be supported, and then cannot be carried forward.
    [DESIGN_SCHEMA, LAYOUT_SCHEMA, WORKLOAD_SCHEMA, grewATitle, twoSteps].forEach((schema) => {
      const oldest = oldestReadable(schema);
      const expected = Array.from({ length: schema.latest - oldest }, (_, step) =>
        String(oldest + step),
      );

      expect(Object.keys(schema.migrations).sort(), schema.kind).toEqual(expected);
    });
  });

  it("catches a gap that the contiguity check would not, at the moment it bites", () => {
    // `gapped` reads `@1` by its own arithmetic and has no step from it.
    expect(oldestReadable(gapped)).toBe(2);
    expect(() => migrateToLatest(gapped, FILE, { schema: "sdc/design@1" })).toThrow(
      /this file is `sdc\/design@1`; this build reads `sdc\/design@2` and newer/,
    );
  });
});

describe("a document at an older version", () => {
  it("migrates, and says that it did", () => {
    const result = migrateToLatest(grewATitle, FILE, { schema: "sdc/design@0", nodes: {} });

    expect(result.migratedFrom).toBe(0);
    expect(result.value).toEqual({
      schema: "sdc/design@1",
      nodes: {},
      title: "Untitled design",
    });
  });

  it("runs every step of a longer chain, in order", () => {
    const result = migrateToLatest(twoSteps, FILE, { schema: "sdc/design@1" });

    expect(result.value["stepped"]).toEqual(["one", "two"]);
    expect(result.value["schema"]).toBe("sdc/design@3");
    expect(result.migratedFrom).toBe(1);
  });

  it("is not touched, and reports nothing, when it is already current", () => {
    const input = { schema: "sdc/design@1", title: "Current" };
    const result = migrateToLatest(grewATitle, FILE, input);

    expect(result.migratedFrom).toBeUndefined();
    expect(result.value).toBe(input);
  });
});

describe("a version this build cannot read", () => {
  it("fails by name, saying what to do about it", () => {
    // The reader is someone whose colleague upgraded first, and the failure
    // they must not get is a heap of validation issues about fields this build
    // has never heard of.
    expect(() => migrateToLatest(DESIGN_SCHEMA, FILE, { schema: "sdc/design@2" })).toThrow(
      "design.yaml: schema — this file is `sdc/design@2`; this build understands up to `sdc/design@1`. Upgrade `kzkt`.",
    );
  });

  it("never reaches Zod, so the message stays the one about versions", () => {
    // The same file also has no `title` and no `nodes`, either of which Zod
    // would complain about first if the order were wrong.
    expect(() => parseDesignText("schema: sdc/design@2\n")).toThrow(/understands up to/);
  });
});

describe("a file that is not one of ours", () => {
  it("says so when the schema line is missing", () => {
    expect(() => parseDesignText("title: no schema line\n")).toThrow(
      "design.yaml: schema — missing, so there is no way to know how to read this",
    );
  });

  it("says so when the schema line is not a schema identifier", () => {
    expect(() => parseDesignText("schema: v1\n")).toThrow(
      "design.yaml: schema — `v1` is not a schema identifier",
    );
  });

  it("says which kind it got when the file is one of ours but the wrong one", () => {
    // The case discovery cannot prevent: a `workload.yaml` copied over a
    // `design.yaml` parses as YAML and is a KZKT document, just not this one.
    expect(() => parseDesignText("schema: sdc/workload@1\n")).toThrow(
      "design.yaml: schema — this is a `workload` document, and a `design` was expected here",
    );
  });

  it("says so when the file is not a mapping at all", () => {
    expect(() => parseDesignText("- one\n- two\n")).toThrow(
      "design.yaml: this file is not a mapping, so it is not a KZKT document",
    );
    expect(() => parseDesignText("")).toThrow(FormatError);
  });
});

describe("what a migrated document loses", () => {
  const AT_ZERO = ["schema: sdc/design@0", "nodes: {}", "edges: {}", ""].join("\n");

  const readAtZero = () => parseVersionedText(DesignDocument, grewATitle, "design.yaml", AT_ZERO);

  it("keeps its positions when it was not migrated", () => {
    const parsed = parseDesignText(toDesignText(toDesignDocument(MAXIMAL)));

    expect(parsed.migratedFrom).toBeUndefined();
    expect(parsed.positions?.get("title")).toBeDefined();
  });

  /**
   * Through the real parser with a synthetic schema, which is why
   * `parseVersionedText` is exported: every shipped schema is at `@1`, so this
   * branch is otherwise unreachable, and a rule nothing can reach is a rule
   * nothing has checked. `docs/FORMAT.md` §8.4.
   */
  it("loses them the moment a migration rewrites what they described", () => {
    const parsed = readAtZero();

    expect(parsed.migratedFrom).toBe(0);
    expect(parsed.positions).toBeUndefined();
  });

  it("still parses, and carries what the migration gave it", () => {
    // The title `@0` did not have, put there by the step and then accepted by
    // Zod — so a migration's output is validated like any other document.
    expect(readAtZero().document.title).toBe("Untitled design");
  });
});

describe("the schema line", () => {
  it("is spelled the one way", () => {
    expect(schemaLine("design", 1)).toBe("sdc/design@1");
    expect(schemaLine("workload", 12)).toBe("sdc/workload@12");
  });
});
