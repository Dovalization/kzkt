import { describe, expect, it } from "vitest";

import { solve } from "@/engine/solver";
import { classEntryRates, createDefaultWorkload } from "@/engine/workload";
import { loadComponentRegistry } from "@/lib/registry";

import type { Scene, WorkloadSpec } from "@/engine/schema";

const REGISTRY = loadComponentRegistry();

/**
 * A share and an absolute rate entering at different nodes — the case the
 * breakdown exists to make legible, and the one a scalar total hides.
 */
const mixed: WorkloadSpec = {
  rps: 2000,
  classes: [
    { id: "user", label: "User traffic", source: "client", rate: { share: 1 } },
    { id: "batch", label: "Nightly batch", source: "worker", rate: { rps: 500 } },
  ],
};

const scene: Scene = {
  schema: "sdc/scene@1",
  id: "scene-1",
  title: "Two sources",
  nodes: [
    { id: "client", component: "traffic.client", replicas: 1 },
    { id: "worker", component: "traffic.client", replicas: 1 },
    { id: "db", component: "storage.nosql", replicas: 4 },
  ],
  edges: [
    { id: "client-db", from: { node: "client" }, to: { node: "db" }, mode: "sync", fanout: 1 },
    { id: "worker-db", from: { node: "worker" }, to: { node: "db" }, mode: "sync", fanout: 1 },
  ],
};

describe("class entry rates", () => {
  it("scales a share with the traffic slider", () => {
    const [user] = classEntryRates(mixed, 4);

    expect(user?.rps).toBe(8000);
    expect(user?.scalesWithTraffic).toBe(true);
  });

  it("leaves an absolute rate alone, however far the slider goes", () => {
    // Turning up user traffic does not speed up your nightly batch job. The
    // readout has to show this holding still, which is why the flag is carried
    // rather than re-derived by whoever draws it.
    const rateAt = (factor: number) =>
      classEntryRates(mixed, factor).find((each) => each.classId === "batch");

    expect(rateAt(1)?.rps).toBe(500);
    expect(rateAt(8)?.rps).toBe(500);
    expect(rateAt(8)?.scalesWithTraffic).toBe(false);
  });

  it("defaults to 1×, so an unset slider is the workload as written", () => {
    expect(classEntryRates(mixed).find((each) => each.classId === "user")?.rps).toBe(2000);
  });

  /**
   * The reason this is one function rather than two. The breakdown above the
   * canvas and the load the solver injects are the same claim, so a divergence
   * between them is a readout that lies — the class of bug nobody reports
   * because the numbers each look plausible alone.
   */
  it("agrees with what the solver actually injects, per class and per source", () => {
    const result = solve(
      { scene, workload: mixed, registryVersion: "test", trafficFactor: 3 },
      { components: REGISTRY },
    );
    const entries = classEntryRates(mixed, 3);

    entries.forEach((entry) => {
      expect(result.nodes[entry.source]?.byClass?.[entry.classId]?.offeredRps).toBeCloseTo(
        entry.rps,
        6,
      );
    });

    const declared = entries.reduce((sum, entry) => sum + entry.rps, 0);
    expect(result.system.totalRps).toBeCloseTo(declared, 6);
  });
});

describe("the default workload", () => {
  it("points its only class at the node it was given", () => {
    const workload = createDefaultWorkload("seed-node");
    const [only] = classEntryRates(workload);

    expect(workload.classes).toHaveLength(1);
    expect(only?.source).toBe("seed-node");
    expect(only?.scalesWithTraffic).toBe(true);
  });
});
