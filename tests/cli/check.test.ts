import { checkDesign } from "kzkt/cli/check";
import { fromDesignDocument, fromWorkloadDocument } from "kzkt/design/format/document";
import { parseDesignText, parseWorkloadText } from "kzkt/design/format/text";
import { COMPONENT_REGISTRY, REGISTRY_VERSION, RULES } from "kzkt/registry/loader";
import { ruleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import type { DesignSource } from "kzkt/cli/check";

/**
 * The claim the whole gate rests on: **`kzkt check` says what the canvas says.**
 *
 * A CLI that quietly disagreed with the app would be worse than no CLI — the
 * pitch is that your build fails for the reason the tool showed you. So this
 * does not assert a list of findings written down here, which would drift the
 * first time a rule changed and pass while both sides were wrong together. It
 * runs the APP's own path — `solve` then `collectFindings(ruleContext(...))`,
 * exactly as `findings-provider.tsx` composes them — and compares.
 */

const GOLDEN = join(import.meta.dirname, "..", "format", "golden");

const CORPUS = ["checkout.fan-out", "feed.read-path", "ingest.write-path", "maximal"];

const sourceFor = (name: string): DesignSource => {
  const read = (file: string) => readFileSync(join(GOLDEN, name, file), "utf8");
  const directory = `kzkt/${name}`;

  return {
    design: {
      directory,
      designPath: `${directory}/design.yaml`,
      layoutPath: `${directory}/layout.yaml`,
      workloadPath: `${directory}/workload.yaml`,
    },
    designText: read("design.yaml"),
    layoutText: undefined,
    workloadText: read("workload.yaml"),
  };
};

/** What the app would show for the same two files. */
const asTheAppWould = (name: string) => {
  const source = sourceFor(name);
  const design = fromDesignDocument(parseDesignText(source.designText).document);
  const workload = fromWorkloadDocument(parseWorkloadText(source.workloadText ?? "").document);
  const solution = solve(
    { design, workload, registryVersion: REGISTRY_VERSION },
    { components: COMPONENT_REGISTRY },
  );

  return collectFindings(RULES, ruleContext(design, solution, COMPONENT_REGISTRY, workload));
};

const checked = (name: string) =>
  checkDesign(sourceFor(name), { components: COMPONENT_REGISTRY, rules: RULES });

describe("kzkt check against the golden corpus", () => {
  CORPUS.forEach((name) => {
    it(`reports for ${name} exactly what the app reports`, () => {
      const outcome = checked(name);
      if (outcome.kind !== "checked") {
        throw new Error(`${name} did not check: ${outcome.reason}`);
      }

      expect(outcome.profiles).toHaveLength(1);
      expect(outcome.profiles[0]?.findings).toEqual(asTheAppWould(name));
    });

    it(`says the same thing twice for ${name}`, () => {
      // `solve()` is pure (invariant 1), which is the property that makes a CI
      // gate possible at all — a check that disagreed with itself between two
      // runs of the same commit would be unusable regardless of what it found.
      expect(JSON.stringify(checked(name))).toBe(JSON.stringify(checked(name)));
    });
  });

  it("finds something to say, so the comparison above is not vacuous", () => {
    // `checkout.fan-out` retries a call with no timeout — the one starter that
    // fires a rule with nothing broken by hand.
    const outcome = checked("checkout.fan-out");
    expect(outcome.kind === "checked" && outcome.profiles[0]?.findings.length).toBeGreaterThan(0);
  });
});

describe("a design the gate cannot check", () => {
  const brokenSource = (mutate: (text: string) => string): DesignSource => {
    const source = sourceFor("checkout.fan-out");
    return { ...source, designText: mutate(source.designText) };
  };

  it("rejects a malformed file, naming the file and the field", () => {
    const outcome = checkDesign(
      brokenSource((text) => text.replace("replicas: 4", "replicas: four")),
      { components: COMPONENT_REGISTRY, rules: RULES },
    );

    expect(outcome.kind).toBe("rejected");
    expect(outcome.kind === "rejected" && outcome.reason).toMatch(/nodes\.orders\.replicas/);
  });

  it("separates a file from a newer build from a file that is wrong", () => {
    // The distinction the exit codes exist for: a colleague's newer file
    // arriving in an older CLI must not read as "your design is broken".
    const outcome = checkDesign(
      brokenSource((text) => text.replace("sdc/design@1", "sdc/design@2")),
      { components: COMPONENT_REGISTRY, rules: RULES },
    );

    expect(outcome.kind).toBe("unsupported");
    expect(outcome.kind === "unsupported" && outcome.reason).toMatch(
      /`sdc\/design@2`.*understands up to.*`sdc\/design@1`/,
    );
  });

  it("refuses to invent a workload for a design that ships none", () => {
    const source = sourceFor("checkout.fan-out");
    const outcome = checkDesign(
      { ...source, workloadText: undefined },
      { components: COMPONENT_REGISTRY, rules: RULES },
    );

    // Grading somebody's architecture against a number they did not choose is
    // the exact species of fiction the positioning exists to refuse.
    expect(outcome.kind).toBe("rejected");
    expect(outcome.kind === "rejected" && outcome.file).toBe("kzkt/checkout.fan-out/workload.yaml");
  });
});

describe("the traffic the gate runs at", () => {
  const withProfile = (source: DesignSource, rps: number): DesignSource => ({
    ...source,
    workloadText: `${source.workloadText ?? ""}profiles:\n  peak:\n    label: Peak\n    rps: ${rps.toString()}\n`,
  });

  it("runs once per named profile, and each result says which", () => {
    const source = withProfile(sourceFor("checkout.fan-out"), 40_000);

    const outcome = checkDesign(source, {
      components: COMPONENT_REGISTRY,
      rules: RULES,
      gateProfiles: ["peak"],
    });

    expect(outcome.kind === "checked" && outcome.profiles.map((each) => each.profile)).toEqual([
      "peak",
    ]);
  });

  it("finds at peak what it does not find at the declared rate", () => {
    // The reason `gateProfiles` exists rather than a `--traffic` flag: the
    // traffic a team gates at is reviewable, and a finding quoted without its
    // factor is a misleading finding.
    const source = withProfile(sourceFor("checkout.fan-out"), 200_000);

    const declared = checkDesign(source, { components: COMPONENT_REGISTRY, rules: RULES });
    const atPeak = checkDesign(source, {
      components: COMPONENT_REGISTRY,
      rules: RULES,
      gateProfiles: ["peak"],
    });

    const count = (outcome: typeof declared) =>
      outcome.kind === "checked" ? (outcome.profiles[0]?.findings.length ?? 0) : -1;

    expect(count(atPeak)).toBeGreaterThan(count(declared));
  });

  it("refuses a profile the workload does not declare", () => {
    // Consistent with the unknown-ignored-rule decision: a gate that silently
    // skips what it was told to run has stopped gating.
    expect(() =>
      checkDesign(sourceFor("checkout.fan-out"), {
        components: COMPONENT_REGISTRY,
        rules: RULES,
        gateProfiles: ["black-friday"],
      }),
    ).toThrow(/`black-friday`.*does not declare/);
  });
});
