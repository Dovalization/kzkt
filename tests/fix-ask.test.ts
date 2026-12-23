import { buildComponentRegistry, buildRuleRegistry } from "kzkt/registry/loader";
import { hasChangeFix } from "kzkt/registry/rule";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { resolveFixAsk } from "@/components/canvas/solve-protocol";

import type { Design } from "kzkt/design/design";
import type { SolveInput } from "kzkt/simulation/output";

/**
 * The worker answers a fix with a command or with "unreachable". A throw instead leaves the
 * preview on "Working out the fix…", because no reply ever comes.
 */

const rule = buildRuleRegistry()
  .filter(hasChangeFix)
  .find((each) => each.id === "circuit-breaker.would-be-tripping");

const design: Design = {
  title: "A provider that times out",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "provider", componentId: "external-api", replicas: 1, rateLimitRps: 100 },
  ],
  edges: [
    {
      id: "client-provider",
      from: { nodeId: "client" },
      to: { nodeId: "provider" },
      mode: "sync",
      fanout: 1,
      timeoutMs: 300,
      circuitBreaker: { errorRateThreshold: 0.5, openMs: 5000 },
    },
  ],
};

describe("a fix asked of the worker", () => {
  it("answers unreachable, with the reason and the call, when a provider runs the node it would size", () => {
    if (!rule) throw new Error("the registry should carry the breaker rule");
    const input: SolveInput = {
      design,
      workload: { ...buildDefaultWorkload("client"), rps: 80 },
      registryVersion: "test",
      trafficFactor: 1,
    };
    const solution = solve(input, { components: buildComponentRegistry() });

    const resolution = resolveFixAsk({
      kind: "fix",
      rule,
      subjects: [{ kind: "edge", id: "client-provider" }],
      input,
      solution,
    });

    expect(resolution).toEqual({
      kind: "unreachable",
      reason: "fixedReplicas",
      subject: { kind: "edge", id: "client-provider" },
    });
  });
});
