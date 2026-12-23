import { findIntegrityProblems } from "kzkt/design/integrity";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { Archetype, getParamScope, SOLVER_FIELD_DOMAIN } from "kzkt/registry/component";
import {
  buildComponentRegistry,
  buildRuleRegistry,
  buildScenarioRegistry,
} from "kzkt/registry/loader";
import { parseComponentFile, parseRuleFile, parseScenarioFile } from "kzkt/registry/yaml";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { splitFirstSentence } from "@/shared/lib/sentences";

/**
 * The registry files are the test corpus, so they have to stay valid.
 *
 * Shape is no longer asserted here — `ComponentDefinition` is a Zod schema, so a file
 * that does not match cannot be loaded at all and this suite fails at the call.
 * What is left is what a schema cannot say: that the corpus exists, that ids are
 * unique across files, and that the failure paths produce a message a
 * contributor can act on.
 */

const BROKEN = join(import.meta.dirname, "..", "fixtures", "broken");

const parseBroken = (file: string) =>
  parseComponentFile(readFileSync(join(BROKEN, file), "utf8"), `tests/fixtures/broken/${file}`);

const parseBrokenRule = (file: string) =>
  parseRuleFile(readFileSync(join(BROKEN, file), "utf8"), `tests/fixtures/broken/${file}`);

const parseBrokenScenario = (file: string) =>
  parseScenarioFile(readFileSync(join(BROKEN, file), "utf8"), `tests/fixtures/broken/${file}`);

describe("registry/components", () => {
  const registry = buildComponentRegistry();

  it("ships a seed corpus", () => {
    expect(registry.size).toBeGreaterThanOrEqual(3);
  });

  it("suggests a CDN after a client, whose first hop is an edge cache as often as a service", () => {
    const cdn = [...registry.values()].find((component) => component.id === "cdn");
    const client = [...registry.values()].find((component) => component.archetype === "client");
    const accepted = client?.ports.out?.flatMap((port) => port.accepts ?? []);

    expect(cdn?.archetype).toBe("cache");
    expect(accepted).toContain(cdn?.archetype);
  });

  it("keeps every affecting param inside the domain of the field it feeds", () => {
    // `ComponentDefinition` already rejects this at load, so the corpus cannot
    // currently violate it — the value here is that the assertion is stated
    // over the real corpus rather than only over a broken fixture, and it
    // fails loudly if the check is ever weakened or removed. `keySkew` was
    // wrong in `event-stream.yaml` for five phases with nothing to catch it.
    const escapes = [...registry.values()].flatMap((component) =>
      component.params.flatMap((spec) =>
        spec.kind !== "number"
          ? []
          : (spec.affects ?? [])
              .filter((field) => {
                const domain = SOLVER_FIELD_DOMAIN[field];
                return spec.min < domain.min || spec.max > domain.max;
              })
              .map((field) => `${component.id}.${spec.key} affects ${field}`),
      ),
    );

    expect(escapes).toEqual([]);
  });

  it("gives every archetype the solver simulates something to place", () => {
    // Coverage, not a count. An archetype with no component is a behaviour the
    // engine implements and the palette cannot reach — which is the gap this
    // corpus carried until Phase 4.5: seven simulated, four placeable, and
    // `spof.single-instance-store` naming two archetypes that could not exist.
    // The same reasoning `CLAUDE.md` applies to `inGroup`: machinery
    // nothing can invoke reads as coverage.
    const covered = new Set([...registry.values()].map((component) => component.archetype));

    expect([...Archetype.options].filter((archetype) => !covered.has(archetype))).toEqual([]);
  });

  /**
   * `inboundEdgeMode` decides what a freshly drawn edge INTO a component starts
   * as, and it is a product claim rather than a mechanism. Two shapes earn it,
   * for different reasons: work HANDED OVER to a queue or a log is
   * fire-and-forget, and a connection HELD open is not being waited on either —
   * drawn sync, a session lands whole on the caller's latency budget. A caller
   * that genuinely waits for a queued answer still says so with `awaited`.
   *
   * Fixed here because the mechanism is two `??` expressions at the insertion
   * sites — there is nothing to get wrong there, and everything to get wrong in
   * which components claim it.
   */
  it("starts an inbound edge async where nobody is waiting on the answer", () => {
    const declared = [...registry.values()]
      .filter((component) => component.inboundEdgeMode !== undefined)
      .map((component) => [component.id, component.inboundEdgeMode] as const)
      .sort();

    expect(declared).toEqual([
      ["event-stream", "async"],
      ["pubsub-topic", "async"],
      ["queue", "async"],
      ["realtime-server", "async"],
    ]);
  });

  it("derives its archetype list from the schema", () => {
    // Guards the drift this file used to carry: a hand-maintained copy of the
    // union that could fall out of step with it silently.
    expect(Archetype.options).toContain("client");
    expect(Archetype.options).toHaveLength(7);
  });

  it("gives every provisioned component a cost weight", () => {
    // `costUnits` is optional in the schema — a `client` has no capacity
    // ceiling and nothing is provisioned for it, so it rightly states none.
    // Coverage over anything that DOES state a ceiling is a corpus policy,
    // the same way archetype coverage is, not a schema-level requirement.
    const provisioned = [...registry.values()].filter(
      (component) => component.baseline.replicaCapacityRps !== undefined,
    );

    expect(provisioned.length).toBeGreaterThan(0);
    expect(provisioned.filter((component) => component.baseline.costUnits === undefined)).toEqual(
      [],
    );
  });

  it("holds the sourced cost weights to the prices they cite", () => {
    /*
     * The three figures that are a published ratio rather than a judgement, and
     * the only guard tying each to its own citation. Every one is an on-demand
     * us-east-1 price for a 2 vCPU machine, read 2026-09-03 from the vendor's
     * own bulk price list — so the comparison is like for like and the ratio is
     * the vendor's arithmetic rather than ours.
     *
     * `costUnits` moved on two of them and the whole suite passed, which is why
     * this exists: a weight can drift from the sentence beside it with nothing
     * to notice, and a note claiming a price the number no longer reflects is
     * worse than the rule of thumb it replaced.
     */
    const HOURLY = {
      "app-server": 0.096, // EC2 m6i.large
      "sql-store": 0.178, // RDS db.m6i.large, PostgreSQL Single-AZ
      cache: 0.158, // ElastiCache cache.m7g.large, Redis
    };
    const baseline = HOURLY["app-server"];

    Object.entries(HOURLY).forEach(([id, hourly]) => {
      const cited = registry.get(id)?.baseline.confidence?.costUnits;

      expect(registry.get(id)?.baseline.costUnits).toBeCloseTo(hourly / baseline, 2);
      // Sourced, dated, and claiming the vendor rather than a practitioner.
      expect(cited?.tier).toBe("vendor-claim");
      expect(cited?.readOn).toBe("2026-09-03");
      expect(cited?.url).toMatch(/^https:\/\/pricing\.us-east-1\.amazonaws\.com\//);
    });
  });

  it("keys every component by its own id", () => {
    [...registry.entries()].forEach(([id, component]) => expect(component.id).toBe(id));
  });

  describe("the line that opens each summary", () => {
    const countSentences = (text: string): number =>
      text === "" ? 0 : 1 + countSentences(splitFirstSentence(text).rest);
    const components = [...registry.values()];

    it.each(components.map((component) => [component.id, component.summary]))(
      "%s ends its line with a blank line, at most two sentences and 90 characters",
      (_id, summary) => {
        expect(summary).toContain("\n");
        const { first } = splitFirstSentence(summary);
        expect(first.length).toBeLessThanOrEqual(90);
        expect(countSentences(first)).toBeLessThanOrEqual(2);
      },
    );

    it("gives no two components the same line", () => {
      const lines = components.map((component) => splitFirstSentence(component.summary).first);
      expect(new Set(lines).size).toBe(lines.length);
    });
  });
});

describe("a malformed component", () => {
  it("names the file", () => {
    expect(() => parseBroken("unknown-archetype.yaml")).toThrow(
      /tests\/fixtures\/broken\/unknown-archetype\.yaml/,
    );
  });

  it("reports a YAML syntax error as a syntax error", () => {
    expect(() => parseBroken("yaml-syntax.yaml")).toThrow(/\(yaml\)/);
  });

  it("names the field for an unknown archetype", () => {
    // The exact mistake Phase 11 records: `worker` is a `service`, not an
    // archetype of its own.
    expect(() => parseBroken("unknown-archetype.yaml")).toThrow(
      /ports\.in\.0\.accepts\.1[\s\S]*expected one of/,
    );
  });

  it("rejects a capacity number with no confidence tier", () => {
    expect(() => parseBroken("uncited-capacity.yaml")).toThrow(
      /baseline\.confidence\.replicaCapacityRps[\s\S]*cites no confidence tier/,
    );
  });

  it("rejects a citation that links a page without dating it", () => {
    // A page is not a fixed thing. Without the day it was read, a user cannot
    // tell a price confirmed this week from one confirmed before the instance
    // class existed. `Cited.readOn`.
    expect(() => parseBroken("undated-citation.yaml")).toThrow(
      /baseline\.confidence\.costUnits\.readOn[\s\S]*without the day it was read/,
    );
  });

  it("rejects a confidence tier for a capacity field that is not set", () => {
    // The direction the old test could not see: a citation for a field the
    // component never states reads as diligence and means nothing.
    expect(() => parseBroken("orphan-confidence.yaml")).toThrow(
      /baseline\.confidence\.hitRate[\s\S]*does not set/,
    );
  });

  it("rejects concurrency that cannot sustain the throughput beside it", () => {
    /*
     * Little's Law between two fields that read as independent. `rps x mean` is
     * how many requests a replica holds at its stated throughput, and declaring
     * fewer slots than that makes the throughput unreachable — with no error,
     * just a node that reports `queueing` at half load because `inFlightRatio`
     * crossed one.
     *
     * The fixture carries the number an earlier draft nearly shipped for
     * `search-index`, on the reasonable grounds that Elasticsearch sizes its
     * search pool at about 25. Every shipped component clears this by 2.1x to
     * 129x; what the check defends against is the next plausible number.
     */
    expect(() => parseBroken("concurrency-below-littles-law.yaml")).toThrow(
      /baseline\.concurrency[\s\S]*25 slots cannot sustain 2000 rps/,
    );
  });

  it("rejects a write service time whose tail sits below its median", () => {
    expect(() => parseBroken("write-tail-below-median.yaml")).toThrow(
      /baseline\.writeServiceTimeMs\.p99[\s\S]*write p99 is 10ms and write p50 is 20ms/,
    );
  });

  it("rejects concurrency that cannot sustain the writes the throughput implies", () => {
    expect(() => parseBroken("write-concurrency-below-littles-law.yaml")).toThrow(
      /baseline\.concurrency[\s\S]*7 slots cannot sustain 500 writes per second/,
    );
  });

  it("rejects a write service time with no confidence tier", () => {
    expect(() => parseBroken("uncited-write-service-time.yaml")).toThrow(
      /baseline\.confidence\.writeServiceTimeMs[\s\S]*cites no confidence tier/,
    );
  });

  it("rejects a component with no ports", () => {
    expect(() => parseBroken("no-ports.yaml")).toThrow(/ports[\s\S]*declares no ports/);
  });

  it("rejects a param whose range leaves the domain of the field it affects", () => {
    // `event-stream.yaml` shipped exactly this for five phases: `keySkew`
    // authored as a 1–20 ratio against a solver that defines it as a fraction
    // and clamps to [0, 1], so the component served 8% of its declared
    // throughput. The param agreed with its own capacity entry, so only a
    // check that knows the field's units could see it.
    expect(() => parseBroken("param-domain-escape.yaml")).toThrow(
      /params\.0[\s\S]*ranges \[1, 20\][\s\S]*defined on \[0, 1\]/,
    );
  });

  it("rejects a param that feeds a share and is not typed as one", () => {
    expect(() => parseBroken("share-without-unit.yaml")).toThrow(
      /params\.0\.unit[\s\S]*"keySkew", a share from 0 to 1, so it needs `unit: share`/,
    );
  });

  it("rejects a capacity number outside the domain of the field it feeds", () => {
    // The param half of this was already guarded; the capacity half was not,
    // and `keySkew` was wrong on both. An unchecked capacity value does not
    // fail — `withSolverDefaults` silently clamps it — so the number the
    // registry states stops being the number the solver uses.
    expect(() => parseBroken("capacity-outside-domain.yaml")).toThrow(
      /baseline\.hitRate[\s\S]*is 5, outside the \[0, 1\]/,
    );
  });

  it("rejects a param whose default is not the capacity it affects", () => {
    expect(() => parseBroken("param-default-not-capacity.yaml")).toThrow(
      /params\.0\.default[\s\S]*defaults to 2000 but the capacity it affects is 3000/,
    );
  });

  it("gives each setting the inspector shows a scope, from the model where it can", () => {
    const scopes = [...buildComponentRegistry().values()].flatMap((component) =>
      component.params
        .filter((spec) => spec.kind !== "text")
        .map((spec) => `${component.id}.${spec.key}: ${String(getParamScope(spec))}`),
    );

    expect(scopes.filter((each) => each.endsWith("undefined"))).toEqual([]);
    expect(scopes).toContain("nosql-store.shards: node");
    expect(scopes).toContain("event-stream.partitions: node");
    expect(scopes).toContain("nosql-store.strategy: node");
    expect(scopes).toContain("queue.queueCapacity: replica");
  });

  it("rejects a param that feeds no solver field and states no scope", () => {
    expect(() => parseBroken("list-without-scope.yaml")).toThrow(
      /params\.0\.scope[\s\S]*affects no solver field, so it states its scope/,
    );
  });

  it("rejects a scope beside affects", () => {
    expect(() => parseBroken("scope-beside-affects.yaml")).toThrow(
      /params\.0\.scope[\s\S]*takes its scope from the fields it affects/,
    );
  });

  it("rejects a backtick in words the inspector prints", () => {
    expect(() => parseBroken("backtick-in-caveat.yaml")).toThrow(
      /caveats\.0[\s\S]*a backtick or \*\* appears on screen/,
    );
  });

  it("rejects `affects` on a param kind the solver never reads", () => {
    expect(() => parseBroken("affects-on-text-param.yaml")).toThrow(
      /params\.0\.affects[\s\S]*only a number param reaches the solver/,
    );
  });
});

describe("registry/rules", () => {
  it("loads", () => {
    // Empty until step 5 authors the six. What this asserts is the wiring: the
    // build emits `RULE_DOCUMENTS`, the loader re-validates it, and an empty
    // corpus is an empty corpus rather than a throw. The "ships six rules"
    // assertion arrives with the rules.
    expect(() => buildRuleRegistry()).not.toThrow();
  });

  it("keeps rule ids unique, because supersededBy names them", () => {
    const rules = buildRuleRegistry();
    expect(new Set(rules.map((rule) => rule.id)).size).toBe(rules.length);
  });
});

describe("a malformed rule", () => {
  it("names the file, the same way a component does", () => {
    expect(() => parseBrokenRule("rule-unknown-severity.yaml")).toThrow(
      /tests\/fixtures\/broken\/rule-unknown-severity\.yaml/,
    );
  });

  it("rejects an empty comparison, which would match every number", () => {
    // The failure this gate exists for. It parses as a rule, it names a real
    // archetype, and it fires on every datastore in every design — a finding
    // that is always true carries nothing, and looks deliberate.
    expect(() => parseBrokenRule("rule-empty-comparison.yaml")).toThrow(
      /matches every number[\s\S]*always fires/,
    );
  });

  it("rejects a matcher arm that no longer exists", () => {
    // `path` was removed in favour of `EdgePredicate.from`/`.to`. Silently
    // accepting one would produce a rule that validates and never matches.
    // The field and the reason: the file's own name holds "match".
    expect(() => parseBrokenRule("rule-path-matcher.yaml")).toThrow(
      /match\.kind\s+Invalid discriminator value/,
    );
  });

  it("rejects a rule that asks for a figure its match does not say is missing", () => {
    expect(() => parseBrokenRule("rule-ask-for-a-stated-figure.yaml")).toThrow(/hasNetworkTime/);
  });

  it("rejects a severity outside the scale the ranking depends on", () => {
    expect(() => parseBrokenRule("rule-unknown-severity.yaml")).toThrow(
      /severity\s+Invalid option/,
    );
  });
});

const scenarioOrThrow = (id: string) => {
  const scenario = buildScenarioRegistry().get(id);
  if (!scenario) throw new Error(`the corpus should carry \`${id}\``);
  return scenario;
};

describe("registry/scenarios", () => {
  it("ships the exercise set, not just the one that proved the pipeline", () => {
    const scenarios = buildScenarioRegistry();

    expect([...scenarios.keys()].sort()).toEqual([
      "checkout.fan-out",
      "collab.live-room",
      "feed.read-path",
      "ingest.write-path",
      "region.split",
      "timeline.fan-out",
    ]);
  });

  it("keeps one scenario that starts from nothing, and some that do not", () => {
    // Both branches of the `starter` check stay exercised by the corpus rather
    // than only by fixtures. `collab.live-room` opens on the entry node alone —
    // build it yourself — and the other three hand over a system that already
    // runs and already misbehaves, which is the framing the tool is for.
    //
    // `feed.read-path` held that role until it gained a starter of its own. The
    // part that matters is that SOME scenario builds from nothing, not which
    // one, so the replacement was authored before the starter was added.
    const starters = [...buildScenarioRegistry().values()].map(
      (each) => each.starter !== undefined,
    );

    expect(starters.filter(Boolean).length).toBeGreaterThan(0);
    expect(starters.filter((has) => !has).length).toBeGreaterThan(0);
  });

  it("gives every starter's traffic somewhere to enter", () => {
    // The schema refuses a scenario that fails this, so it cannot regress
    // silently — asserted anyway because the failure it guards is a confident
    // zero rather than an error, and that is the kind worth stating twice.
    [...buildScenarioRegistry().values()].forEach((scenario) => {
      const reachable = new Set(scenario.starter?.nodes.map((node) => node.id) ?? ["client"]);

      scenario.workload.requestClasses.forEach((requestClass) =>
        expect(reachable.has(requestClass.entryNodeId)).toBe(true),
      );
    });
  });

  it("gives every starter's edges nodes that are there, and real components", () => {
    // `assertStarterIntegrity` refuses a scenario that fails this at load, and this is
    // the same "asserted anyway" as the reachability case above: a dangling edge
    // or a typo'd component id draws nothing and reports nothing, so the design
    // is quietly smaller than it looks.
    const components = buildComponentRegistry();

    [...buildScenarioRegistry().values()].forEach((scenario) =>
      expect(findIntegrityProblems(buildScenarioStarterDesign(scenario), components)).toEqual([]),
    );
  });

  it("carries a starter's groups onto the seeded design", () => {
    /*
     * The schema gap that read as a content gap. Three shipped rules key on a
     * group tag and no scenario could demonstrate any of them, because
     * `ScenarioDesignStarter` had no `groups` — and Zod strips what it does not
     * know, so a `groups:` block parsed cleanly and vanished. Asserted on the
     * SEED rather than the starter, because the seed is what the solver and the
     * rules actually see.
     */
    const seeded = buildScenarioStarterDesign(scenarioOrThrow("region.split"));
    const zones = seeded.groups?.filter((group) => group.tags.includes("trust-zone")) ?? [];

    expect(zones).toHaveLength(2);
    expect(zones.flatMap((group) => group.childIds)).toContain("ledger");
  });

  it("carries a starter's routes onto the seeded design", () => {
    // The same gap `groups` was, one field over: `routes` has been on a design
    // since Phase 45 and a starter had no way to say one, so a `routes:` block
    // parsed cleanly and vanished. Asserted on the seed, for the reason above.
    const seeded = buildScenarioStarterDesign(scenarioOrThrow("checkout.fan-out"));
    const route = seeded.routes?.["orders-ledger"];

    expect(route?.from?.side).toBe("bottom");
    expect(route?.to?.side).toBe("bottom");
    expect(route?.waypoints).toHaveLength(2);
  });

  it("ships at least one starter with an authored route", () => {
    /*
     * So the common real-world configuration — an edge somebody fixed, with a
     * bend — is a thing the tests, the testbeds and the screenshots see on a
     * real board rather than only in fixtures. The corpus had none, and a
     * waypoint trim that dropped every bend fixed off a vertical port shipped
     * unnoticed for that reason. A corpus that quietly lost its last route
     * would be back there.
     */
    const routed = [...buildScenarioRegistry().values()].filter((scenario) => {
      const routes = Object.values(scenario.starter?.routes ?? {});
      return routes.some((route) => (route.waypoints?.length ?? 0) > 0 && route.from !== undefined);
    });

    expect(routed.length).toBeGreaterThan(0);
  });

  it("keys every scenario by its own id", () => {
    [...buildScenarioRegistry().entries()].forEach(([id, scenario]) =>
      expect(scenario.id).toBe(id),
    );
  });
});

describe("a malformed scenario", () => {
  it("names the file, the same way a component and a rule do", () => {
    expect(() => parseBrokenScenario("scenario-unknown-metric.yaml")).toThrow(
      /tests\/fixtures\/broken\/scenario-unknown-metric\.yaml/,
    );
  });

  it("rejects traffic entering a node the starter does not contain", () => {
    // The one that reads as working. Every other malformed file fails to parse
    // or fails to solve; this one parses, solves, and reports zero traffic and
    // passing SLOs on a design nothing ever reached.
    expect(() => parseBrokenScenario("scenario-unreachable-source.yaml")).toThrow(
      /workload\.requestClasses\.0\.entryNodeId[\s\S]*enters nowhere[\s\S]*The starter has: api, db\./,
    );
  });

  it("names the entry node a scenario with no starter has to use", () => {
    expect(() => parseBrokenScenario("scenario-no-starter-unreachable-source.yaml")).toThrow(
      /workload\.requestClasses\.0\.entryNodeId[\s\S]*`entryNodeId` has to be `client` — `api` enters nowhere/,
    );
  });

  it("rejects an SLO metric outside the five the solver actually reports", () => {
    // "latency" is the word a contributor reaches for; `p95`/`p99` name which
    // percentile, and the solver has no field called just that.
    expect(() => parseBrokenScenario("scenario-unknown-metric.yaml")).toThrow(
      /objectives\.0\.metric[\s\S]*expected one of/,
    );
  });
});
