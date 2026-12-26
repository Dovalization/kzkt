import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { buildComponentRegistry, buildRuleRegistry } from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { Design, NodeInstance } from "kzkt/design/design";
import type { SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

const RULE_ID = "queue.consumer-cannot-keep-up";

const components = buildComponentRegistry();
const rules = buildRuleRegistry();

const solveAt = (design: Design, workload: WorkloadInput, trafficFactor = 1): SolveResult =>
  solve({ design, workload, registryVersion: "test", trafficFactor }, { components });

const readFindings = (design: Design, workload: WorkloadInput, solution: SolveResult) =>
  collectFindings(rules, buildRuleContext(design, solution, components, workload));

const getRefusingCalls = (
  design: Design,
  workload: WorkloadInput,
  solution: SolveResult = solveAt(design, workload),
): string[] =>
  readFindings(design, workload, solution)
    .filter((finding) => finding.ruleId === RULE_ID)
    .flatMap((finding) => finding.subjects.map((subject) => subject.id));

const readTestbed = (name: string): { design: Design; workload: WorkloadInput } => {
  const { document } = parseDesignText(
    readFileSync(`docs/evidence/testbeds/product-audit/${name}.design.yaml`, "utf8"),
  );
  const workload = toWorkload(document);
  if (!workload) throw new Error("a testbed has a workload");
  return { design: fromDesignDocument(document), workload };
};

const bufferInto = (consumer: Omit<NodeInstance, "id" | "componentId">): Design => ({
  title: "A consumer behind a queue",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "queue", componentId: "queue", replicas: 1 },
    { id: "consumer", componentId: "worker", ...consumer },
  ],
  edges: [
    {
      id: "publish",
      from: { nodeId: "client" },
      to: { nodeId: "queue" },
      mode: "async",
      fanout: 1,
    },
    {
      id: "consume",
      from: { nodeId: "queue" },
      to: { nodeId: "consumer" },
      mode: "sync",
      fanout: 1,
    },
  ],
  groups: [],
  layout: {},
});

const messages = (rps: number): WorkloadInput => ({
  rps,
  requestClasses: [{ id: "jobs", label: "Jobs", entryNodeId: "client", traffic: { share: 1 } }],
});

/** A consumer of 100 messages a second for each replica, so that its rate is the limit. */
const smallWorker = {
  replicas: 1,
  params: { replicaCapacityRps: 100, serviceTimeP50Ms: 10, serviceTimeP99Ms: 20 },
};

describe("a consumer that refuses part of what its queue gives it", () => {
  it.each([
    ["is saturated", smallWorker, 150],
    ["sheds load", smallWorker, 98],
    ["is at its rate limit", { replicas: 4, rateLimitRps: 250 }, 300],
    ["has no replicas", { replicas: 0 }, 300],
  ])("has the issue on its call where it %s", (_case, consumer, rps) => {
    expect(getRefusingCalls(bufferInto(consumer), messages(rps))).toEqual(["consume"]);
  });

  it.each([
    ["has room", smallWorker, 80],
    ["is under its rate limit", { replicas: 4, rateLimitRps: 400 }, 300],
    ["gets nothing, with no replicas", { replicas: 0 }, 0],
    ["fails by its own error rate", { replicas: 4, params: { errorRate: 0.05 } }, 300],
  ])("has no issue where it %s", (_case, consumer, rps) => {
    expect(getRefusingCalls(bufferInto(consumer), messages(rps))).toEqual([]);
  });

  // A rate limit of 300 messages a second refuses the share of the traffic above it, exactly.
  const limited = bufferInto({ replicas: 4, rateLimitRps: 300 });

  it("has no issue where it refuses just under 1% of what it gets", () => {
    expect(getRefusingCalls(limited, messages(302.7))).toEqual([]);
  });

  it("has the issue where it refuses just over 1% of what it gets", () => {
    expect(getRefusingCalls(limited, messages(303.3))).toEqual(["consume"]);
  });

  it("has no issue where a short queue drops a rare burst at half its rate", () => {
    const worker = components.get("worker");
    if (!worker) throw new Error("the registry has a worker");
    const shortQueue = new Map(components).set("worker", {
      ...worker,
      baseline: { ...worker.baseline, queueCapacity: 4 },
    });
    const design = bufferInto({
      ...smallWorker,
      params: { ...smallWorker.params, concurrency: 4 },
    });
    const workload = messages(50);
    const solution = solve(
      { design, workload, registryVersion: "test" },
      { components: shortQueue },
    );
    const consumer = solution.nodes["consumer"];
    const findings = collectFindings(
      rules,
      buildRuleContext(design, solution, shortQueue, workload),
    );

    expect(consumer?.throughputRps).toBeLessThan(consumer?.offeredRps ?? 0);
    expect(consumer?.status).toBe("healthy");
    expect(findings.map((finding) => finding.ruleId)).not.toContain(RULE_ID);
  });

  it("has the issue beside the full thread pool that causes it", () => {
    const { design, workload } = readTestbed("checkout-queued");
    const findings = readFindings(design, workload, solveAt(design, workload, 2.15));

    expect(findings.map((finding) => finding.ruleId)).toEqual(
      expect.arrayContaining(["service.thread-pool-full", RULE_ID]),
    );
    expect(findings.find((finding) => finding.ruleId === RULE_ID)?.subjects).toEqual([
      { kind: "edge", id: "requests-worker" },
    ]);
  });

  it("has no issue one step below the limit of the pool", () => {
    const { design, workload } = readTestbed("checkout-queued");

    expect(getRefusingCalls(design, workload, solveAt(design, workload, 2))).toEqual([]);
  });

  it("has no issue where the call fails because a call of the consumer fails", () => {
    const { design, workload } = readTestbed("filler");
    const solution = solveAt(design, workload, 2);

    expect(solution.edges["uploads-indexer"]?.errorRate).toBeGreaterThan(0.05);
    expect(getRefusingCalls(design, workload, solution)).toEqual([]);
  });

  it("reads the two rates and not the status", () => {
    const { design, workload } = readTestbed("checkout-queued");
    const solution = solveAt(design, workload, 2.15);
    const worker = solution.nodes["worker"];
    if (!worker) throw new Error("the testbed has a worker");

    const allServed: SolveResult = {
      ...solution,
      nodes: {
        ...solution.nodes,
        worker: { ...worker, throughputRps: worker.offeredRps },
      },
    };

    expect(worker.loadStatus).toBe("queueing");
    expect(getRefusingCalls(design, workload, allServed)).toEqual([]);
  });
});
