import { buildComponentRegistry, buildRuleRegistry } from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectIssues } from "kzkt/simulation/rules/issues-pipeline";
import { solve, solveWithRetryStorm } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import type { Design } from "kzkt/design/design";
import type { SolveInput } from "kzkt/simulation/output";

const components = { components: buildComponentRegistry() };

/** An API that calls one SQL Store. Neither refuses before it is full. */
const toInput = (rps: number, call: { timeoutMs: number; attempts: number }): SolveInput => {
  const design: Design = {
    title: "Retried store",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "api", componentId: "app-server", replicas: 4, params: { shedAbove: 1 } },
      { id: "db", componentId: "sql-store", replicas: 1, params: { shedAbove: 1 } },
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
        timeoutMs: call.timeoutMs,
        ...(call.attempts > 1 ? { retry: { attempts: call.attempts } } : {}),
      },
    ],
  };
  return {
    design,
    workload: { ...buildDefaultWorkload("client"), rps },
    registryVersion: "test",
    trafficFactor: 1,
  };
};

describe("a solve with what the retries can do", () => {
  it("is the calm solve where no call is retried", () => {
    const input = toInput(3000, { timeoutMs: 16, attempts: 1 });

    const shown = solveWithRetryStorm(input, components);

    expect(shown).toEqual({ ...solve(input, components), retryStorm: { state: "calm" } });
  });

  it("is the calm solve where a storm has nothing that holds it", () => {
    const input = toInput(500, { timeoutMs: 40, attempts: 3 });

    const shown = solveWithRetryStorm(input, components);

    expect(shown).toEqual({ ...solve(input, components), retryStorm: { state: "calm" } });
  });

  it("shows the calm figures and names the call where only a burst starts the storm", () => {
    const input = toInput(2000, { timeoutMs: 40, attempts: 3 });
    const storm = solve(input, { ...components, from: "storm" });

    const shown = solveWithRetryStorm(input, components);

    expect(shown.nodes).toEqual(solve(input, components).nodes);
    expect(shown.nodes.db?.status).toBe("healthy");
    expect(shown.edges["api-db"]?.retryStorm).toBe("burst");
    expect(shown.retryStorm).toEqual({
      state: "fails-in-a-burst",
      edgeId: "api-db",
      otherState: { errorRate: storm.system.errorRate },
    });
    expect(storm.system.errorRate).toBeGreaterThan(0.9);
  });

  it("shows the storm where a timeout near the answer time lets ordinary variation start it", () => {
    const input = toInput(3000, { timeoutMs: 16, attempts: 3 });
    const calm = solve(input, components);

    const shown = solveWithRetryStorm(input, components);

    const storm = solve(input, { ...components, from: "storm" });
    expect(calm.nodes.db?.status).toBe("healthy");
    expect(shown.nodes.api).toEqual(storm.nodes.api);
    expect(shown.nodes.db).toEqual({
      ...storm.nodes.db,
      status: "retry-storm",
      isHeldByStorm: true,
    });
    expect(shown.nodes.db?.loadStatus).toBe("saturated");
    expect(shown.edges["api-db"]?.retryStorm).toBe("storm");
    expect(shown.system.isPastBreak).toBe(true);
    expect(shown.retryStorm).toEqual({
      state: "retry-storm",
      edgeId: "api-db",
      otherState: { errorRate: calm.system.errorRate },
    });
  });

  it("skips the burst check where it is not asked for, with the same figures", () => {
    const input = toInput(2000, { timeoutMs: 40, attempts: 3 });

    const shown = solveWithRetryStorm(input, { ...components, shouldCheckBurst: false });

    expect(shown).toEqual({ ...solve(input, components), retryStorm: { state: "calm-or-burst" } });
  });

  it("still shows the storm where it is not asked for a burst", () => {
    const input = toInput(3000, { timeoutMs: 16, attempts: 3 });

    expect(solveWithRetryStorm(input, { ...components, shouldCheckBurst: false })).toEqual(
      solveWithRetryStorm(input, components),
    );
  });

  it("answers at once where a service time gives millions of servers", () => {
    // The wait takes one step for each server. With no limit on them, this solve took minutes. The
    // time is the largest that the inspector accepts.
    const input = toInput(500, { timeoutMs: 1000, attempts: 3 });
    const nodes = input.design.nodes.map((node) =>
      node.id === "db"
        ? { ...node, params: { serviceTimeP50Ms: 4, serviceTimeP99Ms: 86_400_000 } }
        : node,
    );
    const slowStore = { ...input, design: { ...input.design, nodes } };

    const result = solveWithRetryStorm(slowStore, components);

    expect(result.status).toBe("converged");
    expect(result.system.errorRate).toBeCloseTo(1, 2);
  });

  it("gives the same result for the same input", () => {
    const input = toInput(3000, { timeoutMs: 16, attempts: 3 });

    expect(solveWithRetryStorm(input, components)).toEqual(solveWithRetryStorm(input, components));
  });
});

/** An API with few threads. Half of its requests make four calls at once to a small store. */
const toUnsettledCalmInput = (): SolveInput => ({
  design: {
    title: "A storm with a calm state that does not settle",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      {
        id: "api",
        componentId: "app-server",
        replicas: 3,
        params: {
          serviceTimeP50Ms: 30,
          serviceTimeP99Ms: 112.5,
          replicaCapacityRps: 450,
          concurrency: 16,
          errorRate: 0,
        },
      },
      {
        id: "store",
        componentId: "nosql-store",
        replicas: 1,
        params: { replicaCapacityRps: 500, concurrency: 11, shards: 1, keySkew: 0, errorRate: 0 },
      },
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
        id: "api-store",
        from: { nodeId: "api" },
        to: { nodeId: "store" },
        mode: "sync",
        fanout: 4,
        trafficShare: 0.5,
        timeoutMs: 54,
        retry: { attempts: 3 },
      },
    ],
  },
  workload: {
    rps: 213,
    requestClasses: [
      { id: "read", label: "Read", entryNodeId: "client", kind: "read", traffic: { share: 1 } },
    ],
  },
  registryVersion: "test",
  trafficFactor: 1,
});

/** The message of the retry storm issue of a design, as the board shows it. */
const readStormMessage = (input: SolveInput): string | undefined => {
  const solution = solveWithRetryStorm(input, components);
  const context = buildRuleContext(
    input.design,
    solution,
    components.components,
    input.workload,
    1,
  );
  return collectIssues(buildRuleRegistry(), context).find(({ ruleId }) => ruleId === "retry.storm")
    ?.message;
};

const STORM_CAUSE =
  "Retries pile load onto a node that is full, so it refuses more calls and draws more retries.";

describe("a retry storm with a calm state that does not settle", () => {
  it("gives no errors before it, which are only where the iteration stopped", () => {
    const input = toUnsettledCalmInput();

    const shown = solveWithRetryStorm(input, components);

    expect(solve(input, components).status).not.toBe("converged");
    expect(shown.status).toBe("converged");
    expect(shown.retryStorm).toEqual({ state: "retry-storm", edgeId: "api-store" });
    expect(readStormMessage(input)).toBe(STORM_CAUSE);
  });
});

describe("the issue of a retry storm", () => {
  it("gives the errors in the storm and before it", () => {
    expect(readStormMessage(toInput(3000, { timeoutMs: 16, attempts: 3 }))).toBe(
      `${STORM_CAUSE} In the storm, ≈100% of the requests fail. Before it starts, fewer than 1% do.`,
    );
  });
});
