import { checkDesign } from "kzkt/cli/check";
import { annotations, formatReport, toReport } from "kzkt/cli/reporters";
import { parseDesignText } from "kzkt/design/format/text";
import { COMPONENT_REGISTRY, REGISTRY_VERSION, RULES, RULES_VERSION } from "kzkt/registry/loader";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import type { DesignSource } from "kzkt/cli/check";
import type { Report } from "kzkt/cli/reporters";
import type { Issue } from "kzkt/simulation/output";

/**
 * What the three reporters put on the wire.
 *
 * The one that carries the most weight is the anchor: an annotation has to land
 * on the block the issue is ABOUT, and an issue with no subject has to land
 * on the file rather than borrowing a line. Inventing a location for a claim
 * that has none is how line numbers stop being trusted, and once a user has
 * followed one to the wrong field they stop following any of them.
 */

const GOLDEN = join(import.meta.dirname, "..", "format", "golden");

const VERSIONS = { engine: "0.0.0-test", registry: REGISTRY_VERSION, rules: RULES_VERSION };

const sourceFor = (name: string): DesignSource => ({
  design: { designPath: `kzkt/${name}/${name}.design.yaml` },
  designText: readFileSync(join(GOLDEN, `${name}.design.yaml`), "utf8"),
});

const reportFor = (name: string): Report => {
  const source = sourceFor(name);
  const outcome = checkDesign(source, { components: COMPONENT_REGISTRY, rules: RULES });
  const positions = parseDesignText(source.designText).positions;

  return toReport([outcome], () => positions, VERSIONS);
};

describe("a rule of the registry that is new in this version", () => {
  // Which rules are new changes with each version, so the test makes one new.
  // `tests/cli/stricter.test.ts` has the other ways that a rule gets stricter.
  const asNew = (format: "human" | "github" | "sarif"): string => {
    const rules = RULES.map((rule) =>
      rule.id === "retry.without-timeout" ? { ...rule, introducedIn: "0.0.0" } : rule,
    );
    const source = sourceFor("checkout.fan-out");
    const outcome = checkDesign(source, { components: COMPONENT_REGISTRY, rules });
    const report = toReport([outcome], () => undefined, VERSIONS, rules);

    return formatReport(report, format);
  };

  /** A wrapped line break and its indent read as one space. */
  const asProse = (text: string): string => text.replaceAll(/\n */g, " ");

  it("says so after the message, in the human format", () => {
    // The human format wraps at 80 columns, so a line break may stand for a space.
    expect(asProse(asNew("human"))).toContain(
      "takes. — new in kzkt 0.0.0, can block from kzkt 0.1.0",
    );
  });

  it("says nothing of the kind for a rule that no version made stricter", () => {
    const source = sourceFor("checkout.fan-out");
    const outcome = checkDesign(source, { components: COMPONENT_REGISTRY, rules: RULES });
    const human = formatReport(
      toReport([outcome], () => undefined, VERSIONS, RULES),
      "human",
    );

    expect(human).toContain("(retry.without-timeout)");
    expect(human).not.toContain("can block from");
  });
});

describe("the report for a person", () => {
  it("starts a block with the level, the title and the rule id", () => {
    expect(formatReport(reportFor("checkout.fan-out"), "human")).toMatch(
      /^ {2}warn {3}Call with no timeout \(call\.without-timeout\)\n {9}\S+:\d+\n/,
    );
  });

  it("gives one issue on two calls one block, with each place and one message", () => {
    const report = reportFor("checkout.fan-out");
    const retries = report.annotations.filter((each) => each.ruleId === "retry.without-timeout");
    const printed = formatReport(report, "human");

    expect(retries).toHaveLength(2);
    expect(printed.split("(retry.without-timeout)")).toHaveLength(2);
    retries.forEach((each) => {
      expect(printed).toContain(`:${String(each.line)}\n`);
    });
    expect(printed).toContain("1 design read. 2 issues\n");
  });
});

describe("where an annotation points", () => {
  it("lands on the block of the edge each issue is about", () => {
    const report = reportFor("checkout.fan-out");
    const lines = readFileSync(join(GOLDEN, "checkout.fan-out.design.yaml"), "utf8").split("\n");

    // Selected by rule rather than taken from `annotations[0]`, which fixed an
    // ORDER as well as a target: issues rank by severity then subject count,
    // and subjects come out in the document's own edge order, which the writer
    // sorts by key. A second retrying edge sorting ahead of `orders-records`
    // took the first slot and this read as a position-map bug.
    const retries = report.annotations.filter((each) => each.ruleId === "retry.without-timeout");

    expect(retries.map((each) => lines[(each.line ?? 0) - 1]?.trim())).toEqual([
      "orders-ledger:",
      "orders-records:",
    ]);
  });

  it("gives an issue with no subject the file and no line", () => {
    const wholeDesign: Issue = {
      ruleId: "solve.did-not-settle",
      severity: "error",
      subjects: [],
      title: "The solve did not settle",
      message: "This design does not reach a fixed point.",
      meaning: "",
      howToFix: "",
    };

    expect(annotations(wholeDesign, "kzkt/design.yaml", new Map(), undefined)).toEqual([
      expect.objectContaining({ file: "kzkt/design.yaml", line: undefined }),
    ]);
  });

  it("emits one annotation per subject, the way the Issues panel files them", () => {
    const twoSubjects: Issue = {
      ruleId: "spof.single-instance",
      severity: "warn",
      subjects: [
        { kind: "node", id: "alpha" },
        { kind: "node", id: "zeta" },
      ],
      title: "One of these and no more",
      message: "Two nodes, one claim.",
      meaning: "",
      howToFix: "",
    };
    const positions = new Map([
      ["nodes.alpha", { line: 11, column: 3 }],
      ["nodes.zeta", { line: 14, column: 3 }],
    ]);

    expect(
      annotations(twoSubjects, "kzkt/design.yaml", positions, undefined).map((each) => each.line),
    ).toEqual([11, 14]);
  });

  it("gives a migrated file no line at all, and does not guess one", () => {
    // A migration rewrites the values the positions described, so the format
    // drops them (§8.4). A line that is sometimes wrong is worse than none.
    const source = sourceFor("checkout.fan-out");
    const outcome = checkDesign(source, { components: COMPONENT_REGISTRY, rules: RULES });
    if (outcome.kind !== "checked") throw new Error("expected a checked design");

    const asMigrated = toReport(
      [{ ...outcome, migrated: true }],
      () => parseDesignText(source.designText).positions,
      VERSIONS,
    );

    expect(asMigrated.annotations.every((each) => each.line === undefined)).toBe(true);
  });
});

describe("the human report", () => {
  it("names the file, the line, the claim and the rule", () => {
    const written = formatReport(reportFor("checkout.fan-out"), "human");

    expect(written).toContain("kzkt/checkout.fan-out/checkout.fan-out.design.yaml:");
    expect(written).toContain("(retry.without-timeout)");
  });

  it("stamps all three versions, because a red pipeline asks which changed", () => {
    expect(formatReport(reportFor("checkout.fan-out"), "human")).toContain(
      `kzkt 0.0.0-test  registry ${REGISTRY_VERSION}  rules ${RULES_VERSION}`,
    );
  });

  it("says so plainly when there is nothing to report", () => {
    expect(
      formatReport({ annotations: [], rejected: [], designCount: 1, versions: VERSIONS }, "human"),
    ).toContain("Nothing to report.");
  });
});

describe("the GitHub report", () => {
  const written = formatReport(reportFor("checkout.fan-out"), "github");

  it("emits a workflow command Actions turns into an annotation", () => {
    expect(written).toMatch(
      /^::warning file=kzkt\/checkout\.fan-out\/checkout\.fan-out\.design\.yaml,line=\d+,title=/m,
    );
  });

  it("escapes a newline, which would otherwise end the command", () => {
    const report: Report = {
      annotations: [
        {
          file: "kzkt/design.yaml",
          line: 3,
          severity: "warn",
          ruleId: "x.y",
          title: "T",
          message: "one\ntwo",
          profile: undefined,
        },
      ],
      rejected: [],
      designCount: 1,
      versions: VERSIONS,
    };

    expect(formatReport(report, "github")).toContain("one%0Atwo");
  });

  // As `escapeData` and `escapeProperty` of actions/toolkit do, which is GitHub's own client.
  it("escapes what would end a property or a command", () => {
    const report: Report = {
      annotations: [
        {
          file: "a,b:c.design.yaml",
          line: 3,
          severity: "warn",
          ruleId: "x.y",
          title: "Full, at 90%: now",
          message: "100%0A is text, not a newline",
          profile: undefined,
        },
      ],
      rejected: [{ file: "d,e.design.yaml", reason: "line 1\nline 2" }],
      designCount: 2,
      versions: VERSIONS,
    };

    const printed = formatReport(report, "github");

    expect(printed).toContain("file=a%2Cb%3Ac.design.yaml,line=3,title=Full%2C at 90%25%3A now::");
    expect(printed).toContain("100%250A is text, not a newline (x.y)");
    expect(printed).toContain("::error file=d%2Ce.design.yaml::line 1%0Aline 2");
  });
});

describe("the SARIF report", () => {
  const document: unknown = JSON.parse(formatReport(reportFor("checkout.fan-out"), "sarif"));

  /**
   * Asserted against the shape SARIF 2.1.0 REQUIRES rather than against a
   * snapshot of what we happen to emit — the point of adopting an interchange
   * format is that a consumer who knows nothing about us can read it, and a
   * snapshot test would pass just as happily on a document only we understand.
   */
  it("carries the members the specification requires", () => {
    const sarif = document as {
      version: string;
      $schema: string;
      runs: { tool: { driver: { name: string } }; results: unknown[] }[];
    };

    expect(sarif.version).toBe("2.1.0");
    expect(sarif.$schema).toMatch(/sarif-2\.1\.0/);
    expect(sarif.runs).toHaveLength(1);
    expect(sarif.runs[0]?.tool.driver.name).toBe("kzkt");
    expect(sarif.runs[0]?.results.length).toBeGreaterThan(0);
  });

  it("gives every result a level SARIF defines and a location with a uri", () => {
    const results = (document as { runs: { results: Record<string, unknown>[] }[] }).runs[0]
      ?.results;

    results?.forEach((result) => {
      expect(["error", "warning", "note", "none"]).toContain(result["level"]);
      const locations = result["locations"] as {
        physicalLocation: { artifactLocation: unknown };
      }[];
      expect(locations[0]?.physicalLocation.artifactLocation).toHaveProperty("uri");
    });
  });

  it("omits `region` entirely where there is no line rather than inventing one", () => {
    // `startLine: 0` is invalid and `startLine: 1` is a lie, so the member is
    // simply absent for a file-level result.
    const report: Report = {
      annotations: [
        {
          file: "kzkt/design.yaml",
          line: undefined,
          severity: "error",
          ruleId: "x.y",
          title: "T",
          message: "m",
          profile: undefined,
        },
      ],
      rejected: [],
      designCount: 1,
      versions: VERSIONS,
    };
    const emitted = JSON.parse(formatReport(report, "sarif")) as {
      runs: { results: { locations: { physicalLocation: Record<string, unknown> }[] }[] }[];
    };

    expect(emitted.runs[0]?.results[0]?.locations[0]?.physicalLocation).not.toHaveProperty(
      "region",
    );
  });

  it("carries the registry and rules versions a consumer would otherwise lose", () => {
    const properties = (document as { runs: { properties: Record<string, string> }[] }).runs[0]
      ?.properties;

    expect(properties).toEqual({
      registryVersion: REGISTRY_VERSION,
      rulesVersion: RULES_VERSION,
    });
  });
});

describe("every reporter", () => {
  (["human", "sarif", "github"] as const).forEach((format) => {
    it(`writes ${format} byte-identically twice`, () => {
      expect(formatReport(reportFor("checkout.fan-out"), format)).toBe(
        formatReport(reportFor("checkout.fan-out"), format),
      );
    });
  });
});
