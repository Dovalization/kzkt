import { EdgePredicate, Matcher, NumericPredicate, Rule, Severity } from "kzkt/registry/rule";
import { describe, expect, it } from "vitest";

/**
 * The rule format, before there is a matcher to run it.
 *
 * These types sat in the schema unimported since Phase 0, which is exactly why
 * they are worth fixing now: step 0 changed three of them, and nothing else in
 * the codebase would have noticed if a change had been wrong. What is asserted
 * here is only what the shape itself decides — the matcher's semantics belong
 * to its own suite, and whether the shipped corpus is any good belongs to
 * `registry-corpus`.
 */

describe("NumericPredicate", () => {
  it("reads a bare number as equality", () => {
    expect(NumericPredicate.parse(3)).toBe(3);
  });

  it("accepts a band", () => {
    expect(NumericPredicate.parse({ gte: 0.8, lt: 1 })).toEqual({ gte: 0.8, lt: 1 });
  });

  it("rejects an empty comparison, which would match every number", () => {
    // The point of the check: `{}` is a conjunction over nothing, so a rule
    // carrying one fires on everything while looking deliberate. A contributor
    // should meet this at build, not ship a rule that reads as coverage.
    const result = NumericPredicate.safeParse({});
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain("matches every number");
  });

  it("rejects a non-numeric bound rather than coercing it", () => {
    expect(NumericPredicate.safeParse({ gte: "0.8" }).success).toBe(false);
  });
});

describe("Matcher", () => {
  it("takes the five arms it declares", () => {
    const nested: unknown = {
      kind: "all",
      of: [
        { kind: "node", where: { node: { archetype: "datastore" } } },
        { kind: "any", of: [{ kind: "none", of: { kind: "edge", where: { edge: {} } } }] },
      ],
    };

    expect(Matcher.safeParse(nested).success).toBe(true);
  });

  it("rejects an empty `all` or `any`", () => {
    // Same reasoning as the empty comparison: `all` over nothing conjoins over
    // nothing and matches everything, `any` over nothing matches nothing, and
    // both look deliberate on the page.
    expect(Matcher.safeParse({ kind: "all", of: [] }).success).toBe(false);
    expect(Matcher.safeParse({ kind: "any", of: [] }).success).toBe(false);
  });

  it("rejects a `path` matcher, so an old rule fails loudly rather than silently", () => {
    // `path` was removed in favour of `EdgePredicate.from`/`.to` — see the note
    // on `Matcher`. A document still declaring one has to fail at the schema,
    // because the alternative is a rule that parses and never fires.
    const result = Matcher.safeParse({
      kind: "path",
      steps: [{ node: {} }, { edge: { mode: "sync" } }, { node: {} }],
    });

    expect(result.success).toBe(false);
  });
});

describe("EdgePredicate", () => {
  it("reaches the node at either end", () => {
    const parsed = EdgePredicate.parse({
      edge: {
        mode: "sync",
        hasTimeout: false,
        to: { node: { utilisation: { gte: 1 } } },
      },
    });

    expect(parsed.edge.to?.node.utilisation).toEqual({ gte: 1 });
  });

  it("bottoms out — a node predicate cannot reach back to an edge", () => {
    // What keeps `from`/`to` a fixed three-step shape rather than a walker, and
    // why neither needs `z.lazy`.
    expect("edge" in EdgePredicate.shape.edge.shape.from.unwrap().shape).toBe(false);
  });
});

describe("Rule", () => {
  it("parses a complete document", () => {
    const parsed = Rule.parse({
      schema: "kzkt/rule@1",
      id: "retry.without-timeout",
      severity: "error",
      title: "Retry with no timeout",
      message: "This edge retries a call that can wait forever.",
      meaning: "Attempts multiply the load without bounding the wait.",
      howToFix: "Set a timeout.",
      match: {
        kind: "edge",
        where: { edge: { hasRetry: true, hasTimeout: false } },
      },
      supersededBy: ["retry.storm"],
    });

    expect(parsed.id).toBe("retry.without-timeout");
    expect(parsed.match.kind).toBe("edge");
  });

  it("refuses a message for a storm that leaves out the errors before it", () => {
    const parsed = Rule.safeParse({
      schema: "kzkt/rule@1",
      id: "retry.storm",
      severity: "error",
      title: "Retry storm",
      message: "Retries pile load onto a full node.",
      messageInStorm: "In the storm, {inStorm} of the requests fail.",
      meaning: "Retries land on a node that is already full.",
      howToFix: "Add replicas to it.",
      match: { kind: "edge", where: { edge: { hasRetry: true } } },
    });

    expect(parsed.success).toBe(false);
  });

  it("refuses an id with the prefix of the solver's own issues", () => {
    const parsed = Rule.safeParse({
      schema: "kzkt/rule@1",
      id: "solve.retry-storm",
      severity: "error",
      title: "Retry storm",
      message: "Retries pile load onto a saturated node.",
      meaning: "Retries land on a node that is already full.",
      howToFix: "Add replicas to it.",
      match: { kind: "edge", where: { edge: { hasRetry: true } } },
    });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.message).toContain("`solve.`");
  });

  describe("what a version made stricter", () => {
    const rule = {
      schema: "kzkt/rule@1",
      id: "retry.without-timeout",
      severity: "error",
      title: "Retry with no timeout",
      message: "This edge retries a call that can wait forever.",
      meaning: "Attempts multiply the load without bounding the wait.",
      howToFix: "Set a timeout.",
      match: { kind: "edge", where: { edge: { hasRetry: true } } },
    };
    const before = { kind: "edge", where: { edge: { hasRetry: true, hasTimeout: false } } };

    it("takes the level before a raise, and the matcher before a wider one", () => {
      const parsed = Rule.parse({
        ...rule,
        raisedIn: { version: "0.5.0", from: "warn" },
        stricterIn: { version: "0.5.0", before },
      });

      expect(parsed.raisedIn?.from).toBe("warn");
      expect(parsed.stricterIn?.before.kind).toBe("edge");
    });

    it("refuses a `stricterIn` that keeps no matcher", () => {
      // Without the matcher of the version before, each place would block at once.
      expect(Rule.safeParse({ ...rule, stricterIn: { version: "0.5.0" } }).success).toBe(false);
      expect(Rule.safeParse({ ...rule, stricterIn: "0.5.0" }).success).toBe(false);
    });

    it("refuses a `raisedIn` from a level that is not below the rule's", () => {
      const parsed = Rule.safeParse({ ...rule, raisedIn: { version: "0.5.0", from: "error" } });

      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues[0]?.message).toContain("the level before the raise");
    });

    it("refuses a key that it does not know beside `version`", () => {
      const parsed = Rule.safeParse({
        ...rule,
        raisedIn: { version: "0.5.0", from: "warn", before },
      });

      expect(parsed.success).toBe(false);
    });

    it.each(["introducedIn", "raisedIn", "stricterIn"])(
      "refuses a version of `%s` that is not three numbers",
      (key) => {
        const version = "0.5";
        const value = {
          introducedIn: version,
          raisedIn: { version, from: "warn" },
          stricterIn: { version, before },
        }[key];

        const parsed = Rule.safeParse({ ...rule, [key]: value });

        expect(parsed.success).toBe(false);
        expect(JSON.stringify(parsed.error?.issues)).toContain("three numbers");
      },
    );
  });

  describe("a key that the schema does not have", () => {
    const rule = {
      schema: "kzkt/rule@1",
      id: "retry.without-timeout",
      severity: "error",
      title: "Retry with no timeout",
      message: "This edge retries a call that can wait forever.",
      meaning: "Attempts multiply the load without bounding the wait.",
      howToFix: "Set a timeout.",
      match: { kind: "edge", where: { edge: { hasRetry: true } } },
    };

    it("is refused beside the keys of the rule, and named", () => {
      // A misspelt `raisedIn` that the schema dropped would let the rule block at once.
      const parsed = Rule.safeParse({ ...rule, raisedin: { version: "0.5.0", from: "warn" } });

      expect(parsed.success).toBe(false);
      expect(JSON.stringify(parsed.error?.issues)).toContain("raisedin");
    });

    it("is refused for a `before` that is not inside `stricterIn`", () => {
      expect(Rule.safeParse({ ...rule, before: rule.match }).success).toBe(false);
    });

    it("is refused in a clause of the matcher, where it would match each edge", () => {
      const match = { kind: "edge", where: { edge: { hasRetri: true } } };

      expect(Rule.safeParse({ ...rule, match }).success).toBe(false);
    });

    it("is refused in a comparison and in a fix", () => {
      const match = { kind: "node", where: { node: { replicas: { gte: 2, atLeast: 2 } } } };
      const fix = { kind: "ask", field: "timeoutMs", valueFrom: { kind: "scaleOutSearch" } };

      expect(Rule.safeParse({ ...rule, match }).success).toBe(false);
      expect(Rule.safeParse({ ...rule, fix }).success).toBe(false);
    });
  });

  it("fixes the severity scale the ranking depends on", () => {
    // Order matters — issues are ranked by it before the collapsed surface
    // decides what its one visible line says.
    expect(Severity.options).toEqual(["info", "warn", "error"]);
  });

  it("refuses a document that is not a rule", () => {
    expect(Rule.safeParse({ schema: "kzkt/component@1", id: "cache" }).success).toBe(false);
  });
});
