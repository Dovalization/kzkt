import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { COMPONENT_REGISTRY, RULES } from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A design that fails requests must say so with an error, at each traffic: a check that passes such
 * a design is worse than no check.
 */

const ROOT = join(import.meta.dirname, "..", "..");

const DESIGN_FILES = [
  ...readdirSync(join(ROOT, "tests/format/golden"))
    .filter((name) => name.endsWith(".design.yaml"))
    .map((name) => `tests/format/golden/${name}`),
  "kzkt/checkout.design.yaml",
  "designs-template/shop.design.yaml",
  "docs/case-study/black-friday-sale.design.yaml",
];

const FAILED_SHARE_THAT_NEEDS_AN_ERROR = 0.01;

describe("a design that fails more than 1% of its requests", () => {
  it.each(DESIGN_FILES)("has an error in %s at 1x, 4x and 16x", (file) => {
    const document = parseDesignText(readFileSync(join(ROOT, file), "utf8")).document;
    const design = fromDesignDocument(document);
    const workload = toWorkload(document);
    if (!workload) throw new Error(`${file} declares no workload`);

    const silent = [1, 4, 16].filter((trafficFactor) => {
      const solution = solve(
        { design, workload, registryVersion: "test", trafficFactor },
        { components: COMPONENT_REGISTRY },
      );
      const issues = collectFindings(
        RULES,
        buildRuleContext(design, solution, COMPONENT_REGISTRY, workload),
      );
      return (
        solution.system.errorRate > FAILED_SHARE_THAT_NEEDS_AN_ERROR &&
        !issues.some((issue) => issue.severity === "error")
      );
    });

    expect(silent).toEqual([]);
  });
});
