import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { buildDesignWithNodeDown } from "kzkt/simulation/blast-radius";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import { buildBodyRows, hasNoAnswers } from "@/board/node-figures";
import { buildNodeReadings } from "@/components/canvas/inspector/node-readings";

import type { Design } from "kzkt/design/design";
import type { NodeState, SolveInput } from "kzkt/simulation/output";

const components = buildComponentRegistry();

const input = ((): SolveInput => {
  const scenario = buildScenarioRegistry().get("checkout.fan-out");
  if (!scenario) throw new Error("the corpus should carry checkout.fan-out");
  return {
    design: buildScenarioStarterDesign(scenario),
    workload: scenario.workload,
    registryVersion: "test",
    trafficFactor: 1,
  };
})();

const solveNode = (design: Design, nodeId: string, trafficFactor = 1): NodeState => {
  const state = solve({ ...input, design, trafficFactor }, { components }).nodes[nodeId];
  if (!state) throw new Error(`the solve should carry ${nodeId}`);
  return state;
};

const withReplicas = (design: Design, nodeId: string, replicas: number): Design => ({
  ...design,
  nodes: design.nodes.map((node) => (node.id === nodeId ? { ...node, replicas } : node)),
});

/** "Order records" is a fixed fleet, and "Checkout API" has a scaler. */
const fixedFleetAtZero = solveNode(buildDesignWithNodeDown(input.design, "records"), "records");
const scaledFleetAtZero = solveNode(withReplicas(input.design, "orders", 0), "orders");
const idleNode = solveNode(input.design, "records", 0);

describe("hasNoAnswers", () => {
  it("is true for a fixed fleet at zero replicas, which is offered traffic and answers none", () => {
    expect(fixedFleetAtZero.offeredRps).toBeGreaterThan(0);
    expect(hasNoAnswers(fixedFleetAtZero)).toBe(true);
  });

  it("is false for a scaled fleet at zero, because the scaler runs a replica that answers", () => {
    expect(scaledFleetAtZero.throughputRps).toBeGreaterThan(0);
    expect(hasNoAnswers(scaledFleetAtZero)).toBe(false);
  });

  it("is false for an idle node, which is offered nothing", () => {
    expect(idleNode.offeredRps).toBe(0);
    expect(hasNoAnswers(idleNode)).toBe(false);
  });
});

describe("the figures of a node that answers nothing", () => {
  it("gives the card a muted dash for its usage and its p99", () => {
    const rows = buildBodyRows(fixedFleetAtZero, "datastore");
    const usage = rows.find((row) => row.label === "utilisation");
    const p99 = rows.find((row) => row.label === "p99");

    expect(usage).toEqual({ label: "utilisation", value: "—", isMuted: true });
    expect(p99).toEqual({ label: "p99", value: "—", isMuted: true });
  });

  it("gives the card a muted dash for the wait on its calls", () => {
    const stoppedService = solveNode(buildDesignWithNodeDown(input.design, "orders"), "orders");
    const callWait = buildBodyRows(stoppedService, "service").find(
      (row) => row.label === "call wait",
    );

    expect(hasNoAnswers(stoppedService)).toBe(true);
    expect(stoppedService.latencyP99BreakdownMs?.callWaitMs).toBeGreaterThan(0.05);
    expect(callWait).toEqual({ label: "call wait", value: "—", isMuted: true });
  });

  it("gives the inspector a dash with its reason for p99, queue time and shed", () => {
    const { all } = buildNodeReadings("datastore", fixedFleetAtZero, { shedByTheFleet: 0 });
    const byLabel = new Map(all.map((reading) => [reading.label, reading]));

    expect(byLabel.get("p99")).toMatchObject({ value: "—", noValueReason: expect.any(String) });
    expect(byLabel.get("In queue")).toMatchObject({
      value: "—",
      noValueReason: expect.any(String),
    });
    expect(byLabel.get("Shed")).toMatchObject({ value: "—", noValueReason: expect.any(String) });
  });

  it("keeps Offered, Backlog and Cost as figures", () => {
    const { all } = buildNodeReadings("datastore", fixedFleetAtZero, { shedByTheFleet: 0 });

    for (const label of ["Offered", "Backlog", "Cost"]) {
      const reading = all.find((each) => each.label === label);
      expect(reading?.noValueReason).toBeUndefined();
      expect(reading?.value).not.toBe("—");
    }
  });

  it("keeps the real figures of a scaled fleet at zero, which still answers", () => {
    const { all } = buildNodeReadings("service", scaledFleetAtZero, { shedByTheFleet: 0 });
    const rows = buildBodyRows(scaledFleetAtZero, "service");

    expect(all.some((reading) => reading.noValueReason !== undefined)).toBe(false);
    expect(rows.some((row) => row.isMuted)).toBe(false);
  });
});
