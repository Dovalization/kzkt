import { checkDesign } from "kzkt/cli/check";
import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { COMPONENT_REGISTRY, REGISTRY_VERSION, RULES } from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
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

/**
 * The four the registry recognises. `maximal` is deliberately not among them —
 * see below.
 */
const CORPUS = ["checkout.fan-out", "collab.live-room", "feed.read-path", "ingest.write-path"];

const sourceFor = (name: string): DesignSource => {
  const directory = `kzkt/${name}`;

  return {
    design: { designPath: `${directory}/${name}.design.yaml` },
    designText: readFileSync(join(GOLDEN, `${name}.design.yaml`), "utf8"),
  };
};

/**
 * The `workload:` section cut out, indented block and all — a design that is
 * complete and uncheckable, which is a state the format allows on purpose.
 */
const withoutWorkload = (text: string): string => text.replace(/^workload:\n(?: +.*\n)*/m, "");

/** What the app would show for the same file. */
const asTheAppWould = (name: string) => {
  const parsed = parseDesignText(sourceFor(name).designText).document;
  const design = fromDesignDocument(parsed);
  const workload = toWorkload(parsed);
  if (workload === undefined) throw new Error(`${name} declares no workload`);
  const solution = solve(
    { design, workload, registryVersion: REGISTRY_VERSION },
    { components: COMPONENT_REGISTRY },
  );

  return collectFindings(RULES, buildRuleContext(design, solution, COMPONENT_REGISTRY, workload));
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

    it("rejects `maximal`, which is a format document rather than a design", () => {
      /*
       * The layering FORMAT §5.3 states outright: _"A design whose
       * component id no reader recognises still parses; it is an integrity
       * problem, reported by the checker, not a parse failure."_ Param keys are
       * registry references by the same table (§4.3), so the same sentence covers
       * them.
       *
       * `maximal` exists to carry EVERY field at once, and its params are the only
       * place a boolean one appears anywhere — no component in the registry
       * declares one, so the format's `number|string|bool` has no valid design
       * that can exercise its third arm. That makes `maximal` a format fixture and
       * not a design, and the two things are checked by two different layers.
       *
       * Asserted rather than skipped, because "the checker rejects this" is the
       * claim worth fixing: it went unmade until `findParamProblems` existed, and
       * `note` sat in this file as a typo for `notes` the whole time.
       */
      const outcome = checked("maximal");

      expect(outcome.kind).toBe("rejected");
      expect(outcome.kind === "rejected" && outcome.reason).toContain("does not declare");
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
      // Whatever version the fixture declares, raised past what this build
      // reads — hardcoding the from-side re-broke this every time a version
      // shipped, silently, by replacing nothing.
      brokenSource((text) => text.replace(/kzkt\/design@\d+/, "kzkt/design@2")),
      { components: COMPONENT_REGISTRY, rules: RULES },
    );

    expect(outcome.kind).toBe("unsupported");
    expect(outcome.kind === "unsupported" && outcome.reason).toMatch(
      /`kzkt\/design@2`.*understands up to.*`kzkt\/design@1`/,
    );
  });

  it("refuses to invent a workload for a design that declares none", () => {
    const source = sourceFor("checkout.fan-out");
    const outcome = checkDesign(
      { ...source, designText: withoutWorkload(source.designText) },
      { components: COMPONENT_REGISTRY, rules: RULES },
    );

    // Grading somebody's architecture against a number they did not choose is
    // the exact species of fiction the positioning exists to refuse.
    expect(outcome.kind).toBe("rejected");
    expect(outcome.kind === "rejected" && outcome.design.designPath).toBe(
      "kzkt/checkout.fan-out/checkout.fan-out.design.yaml",
    );
    expect(outcome.kind === "rejected" && outcome.reason).toMatch(/no `workload:` section/);
  });
});

describe("the traffic the gate runs at", () => {
  const withProfile = (source: DesignSource, rps: number): DesignSource => ({
    ...source,
    designText: source.designText.replace(
      /^workload:\n/m,
      `workload:\n  profiles:\n    peak:\n      label: Peak\n      rps: ${rps.toString()}\n`,
    ),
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

describe("a profile that states its own mix", () => {
  const outcomeOf = (designText: string) => {
    const outcome = checkDesign(
      { ...sourceFor("checkout.fan-out"), designText },
      { components: COMPONENT_REGISTRY, rules: RULES, gateProfiles: ["peak"] },
    );
    if (outcome.kind !== "checked") throw new Error(outcome.reason);
    return outcome.profiles[0]?.findings;
  };

  const PROFILES =
    "workload:\n  profiles:\n    idle:\n      label: Idle\n      rps: 1\n    peak:\n      label: Peak\n      rps: 12000\n";
  const OWN_MIX =
    "      requestClasses:\n        browse:\n          traffic:\n            share: 0\n        orders:\n          traffic:\n            share: 1\n";

  it("is run with that mix, and not with the declared one", () => {
    const text = sourceFor("checkout.fan-out").designText;
    const declared = text.replace(/^workload:\n/m, PROFILES);
    const overridden = text.replace(/^workload:\n/m, `${PROFILES}${OWN_MIX}`);
    const statedInTheWorkload = declared
      .replace("share: 0.65", "share: 0")
      .replace("share: 0.35", "share: 1");

    expect(outcomeOf(overridden)).toEqual(outcomeOf(statedInTheWorkload));
    expect(outcomeOf(overridden)).not.toEqual(outcomeOf(declared));
  });
});
