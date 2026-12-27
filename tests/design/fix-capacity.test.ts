import { applyCommand } from "kzkt/design/commands";
import { FixUnreachable, resolveFixForFinding } from "kzkt/design/fix";
import { findMessageLoss } from "kzkt/design/fix-proof";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import {
  buildComponentRegistry,
  buildRuleRegistry,
  buildScenarioRegistry,
} from "kzkt/registry/loader";
import { hasChangeFix } from "kzkt/registry/rule";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings, evaluateRules } from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import type { Design, Edge, NodeInstance } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";
import type { Finding, SolveInput } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * "Preview fix" on a rule that adds capacity either gives a size that clears the finding, or says
 * why no size does. A throw of any other kind leaves the dialog on "Working out the fix…".
 */

const COMPONENTS = buildComponentRegistry();
const RULES = buildRuleRegistry();
const BREAKER = { errorRateThreshold: 0.5, openMs: 5000 };

const ruleFor = (ruleId: string) => {
  const rule = RULES.find((candidate) => candidate.id === ruleId);
  if (!rule || !hasChangeFix(rule)) throw new Error(`fixture: no rule "${ruleId}" with a fix`);
  return rule;
};

const node = (id: string, componentId: string, rest: Partial<NodeInstance> = {}): NodeInstance => ({
  id,
  componentId,
  replicas: 1,
  ...rest,
});

const edge = (from: string, to: string, rest: Partial<Edge> = {}): Edge => ({
  id: `${from}-${to}`,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
  ...rest,
});

const designOf = (nodes: NodeInstance[], edges: Edge[]): Design => ({
  title: "Capacity",
  nodes: [node("client", "client"), ...nodes],
  edges,
});

interface Loaded {
  design: Design;
  trafficFactor: number;
  workload?: WorkloadInput;
}

const findingOf = (ruleId: string, loaded: Loaded) => {
  const workload = loaded.workload ?? buildDefaultWorkload("client");
  const input: SolveInput = {
    design: loaded.design,
    workload,
    registryVersion: "test",
    trafficFactor: loaded.trafficFactor,
  };
  const solution = solve(input, { components: COMPONENTS });
  const context = buildRuleContext(loaded.design, solution, COMPONENTS, workload);
  const [finding] = evaluateRules([ruleFor(ruleId)], context);
  return { finding, input, solution };
};

const resolveOn = (ruleId: string, loaded: Loaded): Command => {
  const { finding, input, solution } = findingOf(ruleId, loaded);
  if (!finding) throw new Error(`fixture: expected ${ruleId} to fire`);
  return resolveFixForFinding(ruleFor(ruleId), finding, loaded.design, COMPONENTS, solution, input)
    .command;
};

const findingAfter = (ruleId: string, loaded: Loaded, command: Command): Finding | undefined =>
  findingOf(ruleId, { ...loaded, design: applyCommand(loaded.design, command).design }).finding;

const reasonFor = (ruleId: string, loaded: Loaded) => {
  try {
    resolveOn(ruleId, loaded);
  } catch (error) {
    if (error instanceof FixUnreachable) return { reason: error.reason, subject: error.subject };
    throw error;
  }
  throw new Error("fixture: expected no fix within reach");
};

const RULE = "circuit-breaker.would-be-tripping";

describe("a size that clears the breaker's finding", () => {
  const callOf = (rest: Partial<Edge>): Loaded => ({
    design: designOf(
      [node("api", "app-server")],
      [edge("client", "api", { timeoutMs: 40, circuitBreaker: BREAKER, ...rest })],
    ),
    trafficFactor: 4,
  });

  it.each([
    ["a call that retries", callOf({ retry: { attempts: 3 } })],
    [
      "a timeout set for each request class",
      callOf({ timeoutMs: { byRequestClass: { default: 40 } } }),
    ],
    [
      "a target that waits on a call of its own",
      {
        design: designOf(
          [node("api", "app-server"), node("db", "keyvalue-store", { replicas: 2 })],
          [edge("client", "api", { timeoutMs: 80, circuitBreaker: BREAKER }), edge("api", "db")],
        ),
        trafficFactor: 4,
      },
    ],
  ])("%s", (_name, loaded) => {
    expect(findingAfter(RULE, loaded, resolveOn(RULE, loaded))).toBeUndefined();
  });

  it("clears where a second caller of the same node retries", () => {
    const loaded: Loaded = {
      design: designOf(
        [
          node("a", "app-server", { replicas: 12 }),
          node("b", "app-server", { replicas: 12 }),
          node("api", "app-server"),
        ],
        [
          edge("client", "a"),
          edge("client", "b", { trafficShare: 0.4 }),
          edge("a", "api", { retry: { attempts: 3 } }),
          edge("b", "api", { timeoutMs: 40, circuitBreaker: BREAKER }),
        ],
      ),
      trafficFactor: 10,
      workload: { ...buildDefaultWorkload("client"), rps: 1000 },
    };

    expect(findingAfter(RULE, loaded, resolveOn(RULE, loaded))).toBeUndefined();
  });
});

describe("why no size clears it", () => {
  it("says that the timeout is too short where the hop uses most of it, and offers no smaller fleet", () => {
    const scenario = buildScenarioRegistry().get("region.split");
    if (!scenario) throw new Error("the corpus should carry `region.split`");
    const starter = buildScenarioStarterDesign(scenario);
    const edges = starter.edges.map((each) =>
      each.id === "api-ledger" ? { ...each, timeoutMs: 40, circuitBreaker: BREAKER } : each,
    );

    expect(
      reasonFor(RULE, {
        design: { ...starter, edges },
        trafficFactor: 1,
        workload: scenario.workload,
      }),
    ).toEqual({ reason: "timeoutTooShort", subject: { kind: "edge", id: "api-ledger" } });
  });

  it("says that a provider runs the node", () => {
    const design = designOf(
      [node("provider", "external-api")],
      [edge("client", "provider", { timeoutMs: 300, circuitBreaker: BREAKER })],
    );

    expect(reasonFor(RULE, { design, trafficFactor: 1 }).reason).toBe("fixedReplicas");
  });

  it("says that a retried node still fails with capacity to spare, where what it calls is full", () => {
    const design = designOf(
      [node("api", "app-server"), node("db", "sql-store")],
      [edge("client", "api", { mode: "async", retry: { attempts: 3 } }), edge("api", "db")],
    );
    const workload = { ...buildDefaultWorkload("client"), rps: 12_000 };

    const loaded = { design, trafficFactor: 1, workload };
    const { finding, input, solution } = findingOf("retry.storm", loaded);
    if (!finding) throw new Error("fixture: expected retry.storm to fire");
    const stated = ruleFor("retry.storm");
    // Without the budget, which holds here: this is what the replica search says by itself.
    const rule = { ...stated, fix: { ...stated.fix, retryBudgetFirst: false } };

    expect(() => resolveFixForFinding(rule, finding, design, COMPONENTS, solution, input)).toThrow(
      expect.objectContaining({ reason: "failsWithCapacity" }) as Error,
    );
  });
});

describe("a store with a hot shard behind a caller that retries", () => {
  it("gets a size that clears, though more capacity lets more calls through", () => {
    const loaded: Loaded = {
      design: designOf(
        [
          node("a", "app-server", { replicas: 12 }),
          node("b", "app-server", { replicas: 12 }),
          node("db", "nosql-store", { replicas: 4, params: { keySkew: 0.5 } }),
        ],
        [
          edge("client", "a"),
          edge("client", "b", { trafficShare: 0.4 }),
          edge("a", "db", { retry: { attempts: 3 } }),
          edge("b", "db", { fanout: 5 }),
        ],
      ),
      trafficFactor: 10,
      workload: { ...buildDefaultWorkload("client"), rps: 1000 },
    };
    const hotShard = "datastore.hot-shard";

    expect(findingAfter(hotShard, loaded, resolveOn(hotShard, loaded))).toBeUndefined();
  });
});

describe("one finding about two callers of one node", () => {
  it("sets one size, the larger of the two", () => {
    const design = designOf(
      [
        node("a", "app-server", { replicas: 12 }),
        node("b", "app-server", { replicas: 12 }),
        node("api", "app-server"),
      ],
      [
        edge("client", "a"),
        edge("client", "b", { trafficShare: 0.4 }),
        edge("b", "api", { retry: { attempts: 3 }, timeoutMs: 40 }),
        edge("a", "api", { retry: { attempts: 3 } }),
      ],
    );
    const workload = { ...buildDefaultWorkload("client"), rps: 1000 };
    const loaded = { design, trafficFactor: 10, workload };

    const command = resolveOn("retry.storm", loaded);

    expect(command).toEqual({ op: "setReplicas", nodeId: "api", replicas: 5 });
    expect(findingAfter("retry.storm", loaded, command)).toBeUndefined();
  });
});

describe("how far a search looks", () => {
  /** Each solve reads the component of each node, so the reads of one node count the solves. */
  const countSolves = (ruleId: string, loaded: Loaded): number => {
    const { finding, input, solution } = findingOf(ruleId, loaded);
    if (!finding) throw new Error(`fixture: expected ${ruleId} to fire`);
    const reads: string[] = [];
    const counting = new Map(COMPONENTS);
    counting.get = (componentId) => {
      if (componentId === "client") reads.push(componentId);
      return COMPONENTS.get(componentId);
    };
    solve(input, { components: counting });
    const readsOfOneSolve = reads.splice(0).length;

    expect(() =>
      resolveFixForFinding(ruleFor(ruleId), finding, loaded.design, counting, solution, input),
    ).toThrow(FixUnreachable);
    return reads.length / readsOfOneSolve;
  };

  it("stops once twice the size changes nothing, and does not go on to a hundred thousand", () => {
    const design = designOf(
      [node("api", "app-server", { replicas: 4 })],
      [edge("client", "api", { timeoutMs: 5, circuitBreaker: BREAKER })],
    );

    expect(reasonFor(RULE, { design, trafficFactor: 1 }).reason).toBe("timeoutTooShort");
    expect(countSolves(RULE, { design, trafficFactor: 1 })).toBeLessThanOrEqual(4);
  });

  it.each([
    [
      "a scaler already runs more replicas than the sizes tried first",
      node("api", "app-server", { autoscale: { maxReplicas: 3 } }),
      { timeoutMs: 40 },
      12_000,
    ],
    [
      "each thread is taken, so a figure stands still until the pool has room",
      node("api", "app-server", { params: { concurrency: 8 } }),
      { timeoutMs: 40 },
      4000,
    ],
  ])("goes on where %s", (_name, target, call, rps) => {
    const loaded: Loaded = {
      design: designOf([target], [edge("client", "api", { ...call, circuitBreaker: BREAKER })]),
      trafficFactor: 1,
      workload: { ...buildDefaultWorkload("client"), rps },
    };

    expect(findingAfter(RULE, loaded, resolveOn(RULE, loaded))).toBeUndefined();
  });

  it("goes on where a hot shard has one machine at each of the sizes tried first", () => {
    const loaded: Loaded = {
      design: designOf(
        [node("db", "nosql-store", { replicas: 4, params: { keySkew: 0.4, shards: 8 } })],
        [edge("client", "db")],
      ),
      trafficFactor: 1,
      workload: { ...buildDefaultWorkload("client"), rps: 30_000 },
    };
    const command = resolveOn("datastore.hot-shard", loaded);

    expect(command.op).toBe("setReplicas");
    expect(findingAfter("datastore.hot-shard", loaded, command)).toBeUndefined();
  });
});

describe("a node at its limit", () => {
  const RULE_ID = "capacity.at-limit";
  const solveAfter = (loaded: Loaded) => {
    const { design } = applyCommand(loaded.design, resolveOn(RULE_ID, loaded));
    return findingOf(RULE_ID, { ...loaded, design });
  };

  it("gets the size at which the target refuses nothing, and not one that only sheds", () => {
    const loaded: Loaded = {
      design: designOf(
        [node("api", "app-server", { replicas: 6 }), node("db", "nosql-store")],
        [edge("client", "api"), edge("api", "db", { fanout: 3 })],
      ),
      trafficFactor: 8,
    };
    const { finding, solution } = solveAfter(loaded);

    expect(finding).toBeUndefined();
    expect(solution.nodes.db?.status).toBe("healthy");
  });

  it("counts a full thread pool of the target as refusing, though its rate has room", () => {
    const loaded: Loaded = {
      design: designOf(
        [
          node("api", "app-server", { replicas: 12 }),
          node("busy", "app-server"),
          node("slow", "app-server", {
            replicas: 40,
            params: { serviceTimeP50Ms: 60, serviceTimeP99Ms: 200 },
          }),
        ],
        [edge("client", "api"), edge("api", "busy"), edge("busy", "slow")],
      ),
      trafficFactor: 1,
      workload: { ...buildDefaultWorkload("client"), rps: 4000 },
    };

    expect(solveAfter(loaded).solution.nodes.busy?.status).toBe("healthy");
  });

  it("sizes the nodes of one finding together, because each one lets more load through", () => {
    const scenario = buildScenarioRegistry().get("feed.read-path");
    if (!scenario) throw new Error("the corpus should carry `feed.read-path`");
    const starter = buildScenarioStarterDesign(scenario);
    const loaded: Loaded = {
      design: {
        ...starter,
        // With no timeout, so that the wait on a full target has no limit.
        edges: starter.edges.map(({ timeoutMs, ...each }) =>
          each.id === "edge-feed" ? { ...each, fanout: 5 } : each,
        ),
      },
      trafficFactor: 8,
      workload: scenario.workload,
    };
    const { finding } = findingOf(RULE_ID, loaded);

    expect(finding?.subjects.length).toBeGreaterThan(1);
    expect(findingAfter(RULE_ID, loaded, resolveOn(RULE_ID, loaded))).toBeUndefined();
  });
});

describe("a store that sheds", () => {
  const AT_LIMIT = "capacity.at-limit";
  const STORE = { subjects: [{ kind: "node" as const, id: "db" }] };
  const readsAndWrites = (rps: number, writeShare: number): WorkloadInput => ({
    rps,
    requestClasses: [
      {
        id: "reads",
        label: "Reads",
        entryNodeId: "client",
        kind: "read",
        traffic: { share: 1 - writeShare },
      },
      {
        id: "writes",
        label: "Writes",
        entryNodeId: "client",
        kind: "write",
        traffic: { share: writeShare },
      },
    ],
  });
  const solveOf = (loaded: Loaded) => {
    const input: SolveInput = {
      design: loaded.design,
      workload: loaded.workload ?? buildDefaultWorkload("client"),
      registryVersion: "test",
      trafficFactor: loaded.trafficFactor,
    };
    return { input, solution: solve(input, { components: COMPONENTS }) };
  };
  const resolveForStore = (loaded: Loaded): Command => {
    const { input, solution } = solveOf(loaded);
    return resolveFixForFinding(
      ruleFor(AT_LIMIT),
      STORE,
      loaded.design,
      COMPONENTS,
      solution,
      input,
    ).command;
  };
  const storeAfter = (loaded: Loaded, command: Command) => {
    const { solution } = solveOf({
      ...loaded,
      design: applyCommand(loaded.design, command).design,
    });
    return solution.nodes.db;
  };
  const reasonForStore = (loaded: Loaded) => {
    try {
      resolveForStore(loaded);
    } catch (error) {
      if (error instanceof FixUnreachable) return error.reason;
      throw error;
    }
    throw new Error("fixture: expected no fix within reach");
  };

  it("gets the size that clears it behind a cache with no hits, though it shows the same utilisation at 2 and 4", () => {
    const loaded: Loaded = {
      design: designOf(
        [
          node("api", "app-server", { replicas: 10 }),
          node("cache", "cache", { replicas: 2, params: { hitRate: 0 } }),
          node("db", "sql-store"),
        ],
        [
          edge("client", "api", { timeoutMs: 2000 }),
          edge("api", "cache", { timeoutMs: 500 }),
          edge("cache", "db", { timeoutMs: 400 }),
        ],
      ),
      trafficFactor: 1,
      workload: readsAndWrites(20_000, 0),
    };

    const command = resolveForStore(loaded);

    expect(command).toEqual({ op: "setReplicas", nodeId: "db", replicas: 6 });
    expect(storeAfter(loaded, command)?.loadStatus).toBe("healthy");
  });

  it("gets the size that clears it where reads and writes come on two calls", () => {
    const loaded: Loaded = {
      design: designOf(
        [node("api", "app-server", { replicas: 3 }), node("db", "sql-store", { replicas: 2 })],
        [
          edge("client", "api", { timeoutMs: 2000 }),
          { ...edge("api", "db", { timeoutMs: 800, carries: ["reads"] }), id: "api-db-reads" },
          { ...edge("api", "db", { timeoutMs: 800, carries: ["writes"] }), id: "api-db-writes" },
        ],
      ),
      trafficFactor: 16,
      workload: readsAndWrites(500, 0.2),
    };

    expect(solveOf(loaded).solution.nodes.db?.loadStatus).toBe("shedding");
    expect(resolveForStore(loaded)).toEqual({ op: "setReplicas", nodeId: "db", replicas: 16 });
  });

  const writeHeavy: Loaded = {
    design: designOf(
      [node("api", "app-server", { replicas: 4 }), node("db", "sql-store", { replicas: 4 })],
      [edge("client", "api", { timeoutMs: 3000 }), edge("api", "db", { timeoutMs: 1000 })],
    ),
    trafficFactor: 1,
    workload: readsAndWrites(6000, 0.9),
  };

  it("is out of reach where it sheds and each copy takes each write", () => {
    expect(solveOf(writeHeavy).solution.nodes.db?.loadStatus).toBe("shedding");
    expect(reasonForStore(writeHeavy)).toBe("beyondCapacity");
  });
});

describe("a fix that sets a count proves itself", () => {
  const FIXED_FLEET = "scale.fixed-fleet-saturated";
  const remainingFor = (ruleId: string, loaded: Loaded) => {
    try {
      resolveOn(ruleId, loaded);
    } catch (error) {
      if (error instanceof FixUnreachable) return { reason: error.reason, ...error.remaining };
      throw error;
    }
    throw new Error("fixture: expected no fix within reach");
  };

  it("offers no replicas for a fleet that waits on a full store, and names the store", () => {
    const loaded: Loaded = {
      design: designOf(
        [node("api", "app-server", { replicas: 8 }), node("db", "sql-store", { replicas: 2 })],
        [edge("client", "api"), edge("api", "db", { timeoutMs: 500 })],
      ),
      trafficFactor: 4,
      workload: { ...buildDefaultWorkload("client"), rps: 9000 },
    };

    expect(remainingFor(FIXED_FLEET, loaded)).toMatchObject({
      reason: "stillFails",
      subject: { kind: "node", id: "db" },
      of: "requests",
    });
  });

  it("keeps a fix that clears the requests and delivers more messages, and names where more are lost", () => {
    const scenario = buildScenarioRegistry().get("timeline.fan-out");
    if (!scenario) throw new Error("the corpus should carry `timeline.fan-out`");
    const design = buildScenarioStarterDesign(scenario);
    const input: SolveInput = {
      design,
      workload: scenario.workload,
      registryVersion: "test",
      trafficFactor: 4,
    };
    const solution = solve(input, { components: COMPONENTS });
    const context = buildRuleContext(design, solution, COMPONENTS, scenario.workload, 4);
    // The issue as the panel lists it, which names the fleet that takes the requests.
    const finding = collectFindings(RULES, context).find((each) => each.ruleId === FIXED_FLEET);
    if (!finding) throw new Error(`fixture: expected ${FIXED_FLEET} to fire`);

    const { command, after } = resolveFixForFinding(
      ruleFor(FIXED_FLEET),
      finding,
      design,
      COMPONENTS,
      solution,
      input,
    );
    const { design: candidate } = applyCommand(design, command);

    // 28.8% of the requests fail before and 0.1% after. 16.7% of the messages are lost before
    // and 26.3% after, of more messages: 57k delivered a second before and 71k after.
    expect(after.system.errorRate).toBeLessThan(0.01);
    const loss = findMessageLoss({ design, solution }, { design: candidate, solution: after });
    expect(loss?.nodeId).toBe("delivery");
    expect(loss?.beforeShare).toBeCloseTo(0.167, 2);
    expect(loss?.share).toBeCloseTo(0.263, 2);
  });

  it("names the call that times out where that is where the requests fail", () => {
    const loaded: Loaded = {
      design: designOf(
        [node("api", "app-server", { replicas: 6 }), node("db", "sql-store", { replicas: 2 })],
        [
          edge("client", "api", { timeoutMs: 3000 }),
          edge("api", "db", { timeoutMs: 12, circuitBreaker: { errorRateThreshold: 0.5 } }),
        ],
      ),
      trafficFactor: 1,
      workload: { ...buildDefaultWorkload("client"), rps: 7000 },
    };

    expect(remainingFor(RULE, loaded)).toMatchObject({
      reason: "stillFails",
      subject: { kind: "edge", id: "api-db" },
    });
  });

  it("keeps a size that halves the failures", () => {
    const loaded: Loaded = {
      design: designOf(
        [node("api", "app-server", { replicas: 2 })],
        [edge("client", "api", { timeoutMs: 2000 })],
      ),
      trafficFactor: 1,
      workload: { ...buildDefaultWorkload("client"), rps: 8000 },
    };
    const { finding, input, solution } = findingOf(FIXED_FLEET, loaded);
    if (!finding) throw new Error(`fixture: expected ${FIXED_FLEET} to fire`);

    const { command, after } = resolveFixForFinding(
      ruleFor(FIXED_FLEET),
      finding,
      loaded.design,
      COMPONENTS,
      solution,
      input,
    );

    expect(command).toMatchObject({ op: "setReplicas", nodeId: "api" });
    expect(after.system.errorRate).toBeLessThan(solution.system.errorRate / 2);
  });

  it("keeps the headroom of a node that was not failing, where the design fails elsewhere", () => {
    const scenario = buildScenarioRegistry().get("region.split");
    if (!scenario) throw new Error("the corpus should carry `region.split`");
    const loaded: Loaded = {
      design: buildScenarioStarterDesign(scenario),
      trafficFactor: 8,
      workload: scenario.workload,
    };

    expect(resolveOn("scale.little-capacity-left", loaded)).toMatchObject({ op: "setReplicas" });
  });
});
