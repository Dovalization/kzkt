import { fromDesignDocument, toDesignDocument, toWorkload } from "kzkt/design/format/document";
import { describeOwnersFilled } from "kzkt/design/format/sdc";
import { parseDesignText, toDesignText } from "kzkt/design/format/text";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The line before `kzkt/design@1`, converted on read (FORMAT §8.3).
 *
 * `sdc/` holds each golden file as it was committed at the old line. Each one must convert to the
 * golden file of today, byte for byte: that is the rename table, the old chain and the
 * `ownership` move tested together, against files nobody wrote for this test.
 */
const SDC = join(import.meta.dirname, "sdc");
const GOLDEN = join(import.meta.dirname, "golden");

/** What `kzkt fmt` writes for a file, with no stamp. */
const convert = (text: string): string => {
  const parsed = parseDesignText(text);
  const design = fromDesignDocument(parsed.document);
  return toDesignText(toDesignDocument(design, toWorkload(parsed.document)));
};

const atLine = (line: string, ...rest: string[]): string =>
  [`schema: ${line}`, "title: Old", ...rest, ""].join("\n");

describe("each golden file of the old line", () => {
  const names = readdirSync(SDC).filter((name) => name.endsWith(".design.yaml"));

  it("is kept, one for each golden file of today", () => {
    expect(names.sort()).toEqual(
      readdirSync(GOLDEN)
        .filter((name) => name.endsWith(".design.yaml"))
        .sort(),
    );
  });

  names.forEach((name) => {
    it(`converts ${name} to the golden file of today`, () => {
      const old = readFileSync(join(SDC, name), "utf8");
      expect(convert(old)).toBe(readFileSync(join(GOLDEN, name), "utf8"));
    });
  });

  it("says where the maximal file came from, and names the group it gave owners", () => {
    const parsed = parseDesignText(readFileSync(join(SDC, "maximal.design.yaml"), "utf8"));

    expect(parsed.migratedFromSchemaLine).toMatch(/^sdc\/design@[2-7]$/);
    expect(parsed.positions).toBeUndefined();
    expect(parsed.document.groups?.["g1"]).toMatchObject({
      tags: ["trust-zone"],
      owners: ["Payments"],
    });
    expect(parsed.notes.map(describeOwnersFilled)).toEqual([
      'Group "Payments" (g1) had the tag `ownership`. Its owners are now "Payments". Change them in the inspector if that is not the team.',
    ]);
  });
});

describe("a file of the old line", () => {
  it("is refused at `sdc/design@1`, with what the file needs", () => {
    expect(() => parseDesignText("schema: sdc/design@1\n")).toThrow(
      /this file is `sdc\/design@1`\. `sdc\/design@1` was three files/,
    );
  });

  it("is refused past `@7`, naming what this build reads", () => {
    expect(() => parseDesignText("schema: sdc/design@8\n")).toThrow(
      "schema — this file is `sdc/design@8`; this build reads `kzkt/design@1`, and converts `sdc/design@2` to `@7`",
    );
  });

  it("always reports the conversion, so its positions go", () => {
    // Each file of the old line names `component` on a node, so there is no file that the
    // conversion leaves as it was. §8.4: a document that moved loses its positions.
    const parsed = parseDesignText(atLine("sdc/design@7", "nodes: {}", "edges: {}"));

    expect(parsed.document.schema).toBe("kzkt/design@1");
    expect(parsed.migratedFromSchemaVersion).toBe(7);
    expect(parsed.migratedFromSchemaLine).toBe("sdc/design@7");
    expect(parsed.positions).toBeUndefined();
  });

  it("names a key the way the file spells it, when the file does not parse", () => {
    const text = atLine(
      "sdc/design@7",
      "nodes:",
      "  api:",
      "    component: compute.app_server",
      "    replicas: many",
      "edges: {}",
    );
    expect(() => parseDesignText(text)).toThrow(/^nodes\.api\.replicas — /);
  });
});

describe("@3 → @4 in the old line, the one step of its chain that moves something", () => {
  /**
   * A registry rename reaching into the document format. `serviceTimeMs` on a node meant the p50
   * and never said so, which is the confusion that let a stated median silently invent a tail.
   */
  const atThree = (...node: string[]): string =>
    atLine("sdc/design@3", "nodes:", "  api:", ...node, "edges: {}");

  it("renames the param, and the provenance entry with it", () => {
    const parsed = parseDesignText(
      atThree(
        "    component: compute.app_server",
        "    replicas: 1",
        "    params:",
        "      serviceTimeMs: 40",
        "    provenance:",
        "      serviceTimeMs:",
        "        source: measured",
      ),
    );

    expect(parsed.migratedFromSchemaVersion).toBe(3);
    expect(parsed.document.nodes["api"]?.params).toEqual({ serviceTimeP50Ms: 40 });
    expect(parsed.document.nodes["api"]?.provenance).toEqual({
      serviceTimeP50Ms: { source: "measured" },
    });
  });

  it("leaves every other param where it was, under its new name", () => {
    const parsed = parseDesignText(
      atThree(
        "    component: compute.app_server",
        "    replicas: 1",
        "    params:",
        "      rpsPerReplica: 800",
        "      serviceTimeMs: 40",
      ),
    );

    expect(parsed.document.nodes["api"]?.params).toEqual({
      replicaCapacityRps: 800,
      serviceTimeP50Ms: 40,
    });
  });

  it("does not run for a file at `@4` or later, which already says `serviceTimeP50Ms`", () => {
    const parsed = parseDesignText(
      atLine(
        "sdc/design@4",
        "nodes:",
        "  api:",
        "    component: compute.app_server",
        "    replicas: 1",
        "    params:",
        "      serviceTimeMs: 40",
        "edges: {}",
      ),
    );

    expect(parsed.document.nodes["api"]?.params).toEqual({ serviceTimeMs: 40 });
  });
});

describe("the tag `ownership` of the old line", () => {
  const withGroup = (...group: string[]): string =>
    atLine(
      "sdc/design@7",
      "nodes:",
      "  db:",
      "    component: storage.sql",
      "    replicas: 1",
      "edges: {}",
      "groups:",
      "  team:",
      ...group,
    );

  it("becomes owners named by the group's label, and leaves the other tags", () => {
    const parsed = parseDesignText(
      withGroup("    label: Payments", "    tags: [deployment, ownership]", "    children: [db]"),
    );

    expect(parsed.document.groups?.["team"]).toEqual({
      label: "Payments",
      tags: ["deployment"],
      childIds: ["db"],
      owners: ["Payments"],
    });
    expect(parsed.notes).toEqual([
      { kind: "owners-filled", groupId: "team", groupLabel: "Payments", owner: "Payments" },
    ]);
  });

  it("names the group's id when its label is blank", () => {
    const parsed = parseDesignText(
      withGroup('    label: "  "', "    tags: [ownership]", "    children: [db]"),
    );

    expect(parsed.document.groups?.["team"]?.owners).toEqual(["team"]);
    expect(parsed.notes.map(describeOwnersFilled)).toEqual([
      'Group "team" (team) had the tag `ownership`. Its owners are now "team". Change them in the inspector if that is not the team.',
    ]);
  });

  it("drops `owners` that the file states, which the old line does not know (§4.6)", () => {
    const parsed = parseDesignText(
      withGroup(
        "    label: Payments",
        "    tags: []",
        "    children: [db]",
        "    owners: [Someone]",
      ),
    );

    expect(parsed.document.groups?.["team"]).not.toHaveProperty("owners");
    expect(parsed.notes).toEqual([]);
  });
});
