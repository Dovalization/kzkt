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
  latest: 2,
  migrations: { 1: (document) => ({ ...document, title: "Untitled design" }) },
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

describe("the shipped schema", () => {
  it("is at version 6, and reads every version back to 2", () => {
    // There is one kind now, because there is one file. The layout and the
    // workload versioned independently while they were sidecars; merged into
    // the design document they have no version of their own to state.
    expect(DESIGN_SCHEMA.kind).toBe("design");
    expect(DESIGN_SCHEMA.latest).toBe(7);
    expect(getOldestReadableVersion(DESIGN_SCHEMA)).toBe(2);
  });

  it("ships a chain contiguous from the oldest version it can read", () => {
    // Migrations never disappear (§8.1 rule 1), so a chain is a run of steps
    // from `getOldestReadableVersion` up to `latest`. A gap would be a version that
    // parses, claims to be supported, and then cannot be carried forward.
    [DESIGN_SCHEMA, grewATitle, twoSteps].forEach((schema) => {
      const oldest = getOldestReadableVersion(schema);
      const expected = Array.from({ length: schema.latest - oldest }, (_, step) =>
        String(oldest + step),
      );

      expect(Object.keys(schema.migrations).sort(), schema.kind).toEqual(expected);
    });
  });

  it("says what to do about the one version it cannot carry forward", () => {
    // `@1` was three files and `@2` is one, which a chain that transforms one
    // parsed value cannot express — so the refusal is right and the thing that
    // would be wrong is refusing without saying what the file needs.
    expect(Object.keys(DESIGN_SCHEMA.unreadable ?? {})).toEqual(["1"]);
    expect(() => parseDesignText("schema: sdc/design@1\n")).toThrow(
      /this build reads `sdc\/design@2` and newer\. `@1` was three files/,
    );
  });

  it("only explains versions it genuinely cannot read", () => {
    // A note about a version the chain DOES carry is advice nobody will ever
    // see, and the way it rots is that the migration lands and the note stays.
    Object.keys(DESIGN_SCHEMA.unreadable ?? {}).forEach((version) => {
      expect(Number(version)).toBeLessThan(getOldestReadableVersion(DESIGN_SCHEMA));
    });
  });

  it("catches a gap that the contiguity check would not, at the moment it bites", () => {
    // `gapped` reads `@1` by its own arithmetic and has no step from it.
    expect(getOldestReadableVersion(gapped)).toBe(2);
    expect(() => migrateToLatest(gapped, { schema: "sdc/design@1" })).toThrow(
      /this file is `sdc\/design@1`; this build reads `sdc\/design@2` and newer/,
    );
  });
});

describe("a document at an older version", () => {
  it("migrates, and says that it did", () => {
    const result = migrateToLatest(grewATitle, { schema: "sdc/design@1", nodes: {} });

    expect(result.migratedFromSchemaVersion).toBe(1);
    expect(result.value).toEqual({
      schema: "sdc/design@2",
      nodes: {},
      title: "Untitled design",
    });
  });

  it("runs every step of a longer chain, in order", () => {
    const result = migrateToLatest(twoSteps, { schema: "sdc/design@1" });

    expect(result.value["stepped"]).toEqual(["one", "two"]);
    expect(result.value["schema"]).toBe("sdc/design@3");
    expect(result.migratedFromSchemaVersion).toBe(1);
  });

  it("is not touched, and reports nothing, when it is already current", () => {
    const input = { schema: "sdc/design@2", title: "Current" };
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
    expect(() => migrateToLatest(DESIGN_SCHEMA, { schema: "sdc/design@8" })).toThrow(
      "schema — this file is `sdc/design@8`; this build understands up to `sdc/design@7`. Upgrade `kzkt`.",
    );
  });

  it("never reaches Zod, so the message stays the one about versions", () => {
    // The same file also has no `title` and no `nodes`, either of which Zod
    // would complain about first if the order were wrong.
    expect(() => parseDesignText("schema: sdc/design@8\n")).toThrow(/understands up to/);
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

  it("refuses a design line that carries the registry prefix", () => {
    expect(() => parseDesignText("schema: kzkt/design@7\n")).toThrow(
      "`kzkt/design@7` is not a schema identifier",
    );
  });

  it("says so when the file is not a mapping at all", () => {
    expect(() => parseDesignText("- one\n- two\n")).toThrow(
      "this file is not a mapping, so it is not a KZKT document",
    );
    expect(() => parseDesignText("")).toThrow(FormatError);
  });
});

describe("what a migrated document loses", () => {
  const AT_ONE = ["schema: sdc/design@1", "nodes: {}", "edges: {}", ""].join("\n");

  const readAtOne = () => parseVersionedText(DesignDocument, grewATitle, AT_ONE);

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
    const parsed = parseDesignText(
      ["schema: sdc/design@2", "title: Old but fine", "nodes: {}", "edges: {}", ""].join("\n"),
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
    expect(buildSchemaLine("design", 1)).toBe("sdc/design@1");
    expect(buildSchemaLine("design", 12)).toBe("sdc/design@12");
  });
});

describe("@3 → @4, the first step since @1 that moves something", () => {
  /**
   * A registry rename reaching into the document format. `serviceTimeMs` on a
   * node meant the p50 and never said so, which is the confusion that let a
   * stated median silently invent a tail — and a param key nothing resolves is
   * not inert, since `assertDesignIntegrity` reports it and the solver quietly
   * uses the component's own default instead.
   */
  const atThree = (node: string): string =>
    ["schema: sdc/design@3", "title: Old", "nodes:", `  api:`, node, "edges: {}", ""].join("\n");

  it("renames the param, and says it migrated", () => {
    const parsed = parseDesignText(
      atThree(
        [
          "    component: compute.app_server",
          "    replicas: 1",
          "    params:",
          "      serviceTimeMs: 40",
        ].join("\n"),
      ),
    );

    expect(parsed.migratedFromSchemaVersion).toBe(3);
    expect(parsed.document.nodes["api"]?.params).toEqual({ serviceTimeP50Ms: 40 });
  });

  it("renames the provenance entry with it", () => {
    /*
     * Missing this would be worse than losing the claim: a `measured` source
     * left on `serviceTimeMs` would sit on a param that no longer exists, so
     * the design would report a measurement for a number the registry supplied.
     */
    const parsed = parseDesignText(
      atThree(
        [
          "    component: compute.app_server",
          "    replicas: 1",
          "    params:",
          "      serviceTimeMs: 40",
          "    provenance:",
          "      serviceTimeMs:",
          "        source: measured",
        ].join("\n"),
      ),
    );

    expect(parsed.document.nodes["api"]?.provenance).toEqual({
      serviceTimeP50Ms: { source: "measured" },
    });
  });

  it("leaves every other param where it was", () => {
    const parsed = parseDesignText(
      atThree(
        [
          "    component: compute.app_server",
          "    replicas: 1",
          "    params:",
          "      rpsPerReplica: 800",
          "      serviceTimeMs: 40",
        ].join("\n"),
      ),
    );

    expect(parsed.document.nodes["api"]?.params).toEqual({
      replicaCapacityRps: 800,
      serviceTimeP50Ms: 40,
    });
  });

  it("keeps the positions of a design it had nothing to rename", () => {
    /*
     * The `Migration` contract, and the reason it is worth having. Most designs
     * state no service time, so this step returns its argument for them — and
     * §8.4 only drops positions for a document that actually moved. Without it
     * a rename affecting a handful of designs would take `kzkt check`'s
     * annotations away from all of them.
     */
    const parsed = parseDesignText(
      atThree(["    component: compute.app_server", "    replicas: 3"].join("\n")),
    );

    expect(parsed.migratedFromSchemaVersion).toBeUndefined();
    expect(parsed.positions?.get("title")).toEqual({ line: 2, column: 1 });
  });
});
