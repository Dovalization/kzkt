import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import { buildNodeReadings } from "@/components/canvas/inspector/node-readings";

import type { NodeInstance } from "kzkt/design/design";

const components = buildComponentRegistry();

interface NodeCase {
  scenarioId: string;
  nodeId: string;
  trafficFactor?: number;
  patch?: Partial<NodeInstance>;
}

const readingsOf = ({ scenarioId, nodeId, trafficFactor = 1, patch }: NodeCase) => {
  const scenario = buildScenarioRegistry().get(scenarioId);
  if (!scenario) throw new Error(`the corpus should carry ${scenarioId}`);
  const starter = buildScenarioStarterDesign(scenario);
  const nodes = starter.nodes.map((node) => (node.id === nodeId ? { ...node, ...patch } : node));
  const design = { ...starter, nodes };
  const { workload } = scenario;
  const state = solve({ design, workload, trafficFactor, registryVersion: "test" }, { components })
    .nodes[nodeId];
  const component = components.get(nodes.find((node) => node.id === nodeId)?.componentId ?? "");
  if (!state || !component) throw new Error(`the design should carry ${nodeId}`);
  return buildNodeReadings(component.archetype, state);
};

const labelsOf = (nodeCase: NodeCase): string[] =>
  readingsOf(nodeCase).all.map((reading) => reading.label);

describe("the readings of a node: how much, how long and how it fails", () => {
  it("are four on a healthy service", () => {
    expect(labelsOf({ scenarioId: "checkout.fan-out", nodeId: "orders" })).toEqual([
      "Offered",
      "p50",
      "p99",
      "Errors",
    ]);
  });

  it("put the hit rate of a cache first", () => {
    expect(labelsOf({ scenarioId: "checkout.fan-out", nodeId: "history" })).toEqual([
      "Hit rate",
      "Offered",
      "p50",
      "p99",
      "Errors",
    ]);
  });

  it("have the skew of a store only where its key is uneven", () => {
    expect(labelsOf({ scenarioId: "feed.read-path", nodeId: "posts" })).toEqual([
      "Offered",
      "Skew",
      "p50",
      "p99",
      "Errors",
    ]);
    expect(labelsOf({ scenarioId: "feed.read-path", nodeId: "graph" })).not.toContain("Skew");
  });

  it("leave out a queue's backlog of zero, and a service's backlog always", () => {
    const queue = { scenarioId: "timeline.fan-out", nodeId: "fanout", trafficFactor: 2 };
    expect(labelsOf(queue)).not.toContain("Backlog");
    expect(readingsOf(queue).compact.map((reading) => reading.label)).toEqual([
      "In queue",
      "Errors",
    ]);
    expect(
      labelsOf({ scenarioId: "checkout.fan-out", nodeId: "orders", trafficFactor: 8 }),
    ).not.toContain("Backlog");
  });

  it("keep two when the header is compact: the p99, or a queue's time in queue, and the errors", () => {
    const compactOf = (nodeId: string) =>
      readingsOf({ scenarioId: "checkout.fan-out", nodeId }).compact.map((each) => each.label);

    expect(compactOf("orders")).toEqual(["p99", "Errors"]);
    expect(compactOf("edge")).toEqual(["p99", "Errors"]);
    expect(compactOf("ledger")).toEqual(["p99", "Errors"]);
    expect(compactOf("history")).toEqual(["p99", "Errors"]);
    expect(compactOf("notify")).toEqual(["In queue", "Errors"]);
    expect(compactOf("client")).toEqual(["p99", "Errors"]);
  });

  it("have no cost and no capacity on a client", () => {
    expect(labelsOf({ scenarioId: "checkout.fan-out", nodeId: "client" })).toEqual([
      "Sends",
      "p50",
      "p99",
      "Errors",
    ]);
  });

  it("have the connections in the place of both latencies, where connections are the limit", () => {
    const { all, compact } = readingsOf({
      scenarioId: "checkout.fan-out",
      nodeId: "orders",
      patch: { componentId: "realtime-server", replicas: 1, autoscale: undefined },
    });

    expect(all.map((reading) => reading.label)).toEqual(["Offered", "In flight", "Errors"]);
    expect(all[1]?.value).toMatch(/^\d+k\/50k$/);
    expect(compact.map((reading) => reading.label)).toEqual(["In flight", "Errors"]);
  });
});
