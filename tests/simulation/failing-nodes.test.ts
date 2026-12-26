import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { buildComponentRegistry, buildRuleRegistry } from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solve, solveWithRetryStorm } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { Design, Edge } from "kzkt/design/design";

const components = buildComponentRegistry();
const rules = buildRuleRegistry();

const solveAndRead = (
  design: Design,
  workload: Parameters<typeof solve>[0]["workload"],
  trafficFactor = 1,
) => {
  const solution = solve(
    { design, workload, registryVersion: "test", trafficFactor },
    { components },
  );
  const context = buildRuleContext(design, solution, components, workload);
  return { solution, findings: collectFindings(rules, context) };
};

const EXAMPLES = [
  ...readdirSync("tests/format/golden")
    .filter((name) => name.endsWith(".design.yaml"))
    .map((name) => `tests/format/golden/${name}`),
  "kzkt/checkout.design.yaml",
  "designs-template/shop.design.yaml",
  "docs/case-study/black-friday-sale.design.yaml",
];

describe("the nodes that fail because of an issue", () => {
  it.each(EXAMPLES)("%s: each failing node has an error or is listed under one", (file) => {
    const { document } = parseDesignText(readFileSync(file, "utf8"));
    const design = fromDesignDocument(document);
    const workload = toWorkload(document);
    if (!workload) throw new Error("an example has a workload");

    const silent = [1, 4, 16].flatMap((trafficFactor) => {
      const { solution, findings } = solveAndRead(design, workload, trafficFactor);
      const spoken = new Set(
        findings
          .filter((finding) => finding.severity === "error")
          .flatMap((finding) => [
            ...finding.subjects.map((subject) => subject.id),
            ...(finding.alsoFailing ?? []),
          ]),
      );
      return Object.entries(solution.nodes)
        .filter(([nodeId, state]) => state.status === "failing" && !spoken.has(nodeId))
        .map(([nodeId]) => `${String(trafficFactor)}x ${nodeId}`);
    });

    expect(silent).toEqual([]);
  });

  const edge = (from: string, to: string, rest: Partial<Edge> = {}): Edge => ({
    id: `${from}-${to}`,
    from: { nodeId: from },
    to: { nodeId: to },
    mode: "sync",
    fanout: 1,
    ...rest,
  });
  const workload = {
    rps: 20_000,
    requestClasses: [{ id: "reads", label: "Reads", entryNodeId: "client", traffic: { share: 1 } }],
  };
  const buildChain = (mode: Edge["mode"]): Design => ({
    title: "A full store at the end",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "api", componentId: "app-server", replicas: 40 },
      { id: "worker", componentId: "app-server", replicas: 40 },
      { id: "db", componentId: "sql-store", replicas: 1 },
    ],
    edges: [edge("client", "api"), edge("api", "worker", { mode }), edge("worker", "db")],
  });

  it("lists each node above the full one on the issue at the cause, in the design's order", () => {
    const { findings } = solveAndRead(buildChain("sync"), workload);

    expect(findings.filter((finding) => finding.alsoFailing)).toMatchObject([
      { severity: "error", subjects: [{ id: "db" }], alsoFailing: ["client", "api", "worker"] },
    ]);
  });

  it("lists the caller of many calls, each of which fails too rarely to see alone", () => {
    const design: Design = {
      title: "Many calls",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 40 },
        { id: "cache", componentId: "cache", replicas: 12 },
      ],
      edges: [edge("client", "api"), edge("api", "cache", { fanout: 150 })],
    };

    const { findings } = solveAndRead(design, { ...workload, rps: 200 });

    expect(findings.find((each) => each.ruleId === "call.many-calls-add-up")?.alsoFailing).toEqual([
      "client",
      "api",
    ]);
  });

  it("passes no failure up a call that nothing waits on", () => {
    const { findings } = solveAndRead(buildChain("async"), workload);

    // The worker waits on the full store. Its caller does not wait on it.
    expect(findings.flatMap((finding) => finding.alsoFailing ?? [])).toEqual(["worker"]);
  });
});

describe("a store that a retry storm holds full", () => {
  const callTo = (id: string, from: string, to: string, rest: Partial<Edge> = {}): Edge => ({
    id,
    from: { nodeId: from },
    to: { nodeId: to },
    mode: "sync",
    fanout: 1,
    ...rest,
  });
  const readStorm = (apiReplicas: number, rps: number, retried: Partial<Edge>) => {
    const design: Design = {
      title: "Retried store",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: apiReplicas },
        { id: "db", componentId: "sql-store", replicas: 1 },
      ],
      edges: [callTo("client-api", "client", "api"), callTo("api-db", "api", "db", retried)],
    };
    const workload = { ...buildDefaultWorkload("client"), rps };
    const solution = solveWithRetryStorm(
      { design, workload, registryVersion: "test", trafficFactor: 1 },
      { components },
    );
    const findings = collectFindings(
      rules,
      buildRuleContext(design, solution, components, workload),
    );
    return { solution, findings };
  };
  const listRuleIdsOn = (findings: readonly { ruleId: string; subjects: { id: string }[] }[]) =>
    findings
      .filter((finding) => finding.subjects.some((subject) => subject.id === "db"))
      .map((finding) => finding.ruleId);

  it("has its issue at the storm when it keeps up in the calm state", () => {
    const { solution, findings } = readStorm(4, 3000, { retry: { attempts: 3 }, timeoutMs: 16 });
    const storm = findings.find((finding) => finding.ruleId === "retry.storm");

    expect(solution.nodes.db?.isHeldByStorm).toBe(true);
    expect(listRuleIdsOn(findings)).not.toContain("capacity.at-limit");
    expect(storm?.alsoFailing).toContain("db");
  });

  it("keeps its own issue when it is over its limit in the calm state too", () => {
    const { solution, findings } = readStorm(8, 3500, { retry: { attempts: 2 }, timeoutMs: 25 });

    expect(solution.retryStorm?.state).toBe("retry-storm");
    expect(solution.nodes.db?.isHeldByStorm).toBeUndefined();
    expect(listRuleIdsOn(findings)).toContain("capacity.at-limit");
    expect(findings.map((finding) => finding.ruleId)).toContain("retry.storm");
  });
});
