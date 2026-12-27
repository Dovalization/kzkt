import { resolveFixForFinding } from "kzkt/design/fix";
import { buildComponentRegistry, buildRuleRegistry } from "kzkt/registry/loader";
import { hasChangeFix } from "kzkt/registry/rule";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { evaluateRules } from "kzkt/simulation/rules/findings-pipeline";
import { DEFAULT_BREAKER_THRESHOLD_SHARE } from "kzkt/simulation/rules/predicates";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import type { Design, Edge } from "kzkt/design/design";

const COMPONENTS = buildComponentRegistry();
const RULE = buildRuleRegistry().filter((rule) => rule.id === "circuit-breaker.would-be-tripping");
const WORKLOAD = { ...buildDefaultWorkload("client"), rps: 7000 };

const withBreaker = (
  circuitBreaker: NonNullable<Edge["circuitBreaker"]>,
  apiReplicas = 6,
): Design => ({
  title: "A breaker on a call that times out",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: apiReplicas },
    { id: "db", componentId: "sql-store", replicas: 2 },
  ],
  edges: [
    {
      id: "client-api",
      from: { nodeId: "client" },
      to: { nodeId: "api" },
      mode: "sync",
      fanout: 1,
    },
    {
      id: "api-db",
      from: { nodeId: "api" },
      to: { nodeId: "db" },
      mode: "sync",
      fanout: 1,
      timeoutMs: 14,
      circuitBreaker,
    },
  ],
});

const solveWith = (design: Design, workload = WORKLOAD) =>
  solve(
    { design, workload, registryVersion: "test", trafficFactor: 1 },
    { components: COMPONENTS },
  );

const findingsOn = (design: Design, workload = WORKLOAD) =>
  evaluateRules(RULE, buildRuleContext(design, solveWith(design, workload), COMPONENTS, workload));

const firesOn = (design: Design): boolean => findingsOn(design).length > 0;

/** The solver does not read the threshold, so every breaker below sees this share time out. */
const TIMEOUT_RATE = solveWith(withBreaker({})).edges["api-db"]?.timeoutRate ?? 0;

describe("circuit-breaker.would-be-tripping", () => {
  it("has a call whose timeouts sit between 1% and the default line", () => {
    expect(TIMEOUT_RATE).toBeGreaterThan(0.01);
    expect(TIMEOUT_RATE).toBeLessThan(DEFAULT_BREAKER_THRESHOLD_SHARE);
  });

  it("is silent at the default line where the breaker states none", () => {
    expect(firesOn(withBreaker({ openMs: 5000 }))).toBe(false);
  });

  it("fires at a stated line below the share that times out", () => {
    expect(firesOn(withBreaker({ errorRateThreshold: TIMEOUT_RATE - 0.01 }))).toBe(true);
  });

  it("is silent at a stated line above the share that times out", () => {
    expect(firesOn(withBreaker({ errorRateThreshold: TIMEOUT_RATE + 0.01 }))).toBe(false);
  });

  it("offers the replicas that bring the timeouts under a stated line, and not under 20%", () => {
    // At 10,000 requests a second, 2 stores time out on each call, 3 on 13.3% and 4 on 12.0%.
    const workload = { ...WORKLOAD, rps: 10_000 };
    const design = withBreaker({ errorRateThreshold: 0.13 }, 12);
    const [rule] = RULE;
    const [finding] = findingsOn(design, workload);
    if (rule === undefined || !hasChangeFix(rule) || finding === undefined) {
      throw new Error("the rule did not fire, or has no fix to work out");
    }

    const input = { design, workload, registryVersion: "test", trafficFactor: 1 };
    const { command, after } = resolveFixForFinding(
      rule,
      finding,
      design,
      COMPONENTS,
      solveWith(design, workload),
      input,
    );

    expect(command).toMatchObject({ nodeId: "db", replicas: 4 });
    expect(after.edges["api-db"]?.timeoutRate).toBeLessThan(0.13);
  });
});
