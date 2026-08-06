import { describe, expect, it } from "vitest";

import { loadComponentRegistry } from "@/registry/loader";
import { solve } from "@/simulation/solver";
import {
  classEntryRatesFrom,
  classesForRatio,
  createDefaultWorkload,
  simpleWorkloadFrom,
} from "@/simulation/workload";

import type { Design } from "@/design/design";
import type { WorkloadSpec } from "@/simulation/workload";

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

const design: Design = {
  schema: "sdc/design@1",
  id: "design-1",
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
    const [user] = classEntryRatesFrom(mixed, 4);

    expect(user?.rps).toBe(8000);
    expect(user?.scalesWithTraffic).toBe(true);
  });

  it("leaves an absolute rate alone, however far the slider goes", () => {
    // Turning up user traffic does not speed up your nightly batch job. The
    // readout has to show this holding still, which is why the flag is carried
    // rather than re-derived by whoever draws it.
    const rateAt = (factor: number) =>
      classEntryRatesFrom(mixed, factor).find((each) => each.classId === "batch");

    expect(rateAt(1)?.rps).toBe(500);
    expect(rateAt(8)?.rps).toBe(500);
    expect(rateAt(8)?.scalesWithTraffic).toBe(false);
  });

  it("defaults to 1×, so an unset slider is the workload as written", () => {
    expect(classEntryRatesFrom(mixed).find((each) => each.classId === "user")?.rps).toBe(2000);
  });

  /**
   * The reason this is one function rather than two. The breakdown above the
   * canvas and the load the solver injects are the same claim, so a divergence
   * between them is a readout that lies — the class of bug nobody reports
   * because the numbers each look plausible alone.
   */
  it("agrees with what the solver actually injects, per class and per source", () => {
    const result = solve(
      { design, workload: mixed, registryVersion: "test", trafficFactor: 3 },
      { components: REGISTRY },
    );
    const entries = classEntryRatesFrom(mixed, 3);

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
    const [only] = classEntryRatesFrom(workload);

    expect(workload.classes).toHaveLength(1);
    expect(only?.source).toBe("seed-node");
    expect(only?.scalesWithTraffic).toBe(true);
  });
});

describe("the read/write split", () => {
  it("reads the un-split default as 0% writes, without touching it", () => {
    // The point of the whole detection: a workload nobody has split yet stays
    // exactly the one class `createDefaultWorkload` wrote, and the panel can
    // still show it as a ratio.
    const workload = createDefaultWorkload("client");

    expect(simpleWorkloadFrom(workload)).toEqual({ source: "client", writeShare: 0 });
    expect(workload.classes).toHaveLength(1);
  });

  it("reads a lone write-only class as 100% writes", () => {
    const workload: WorkloadSpec = {
      rps: 2000,
      classes: [{ id: "w", label: "Writes", source: "client", kind: "write", rate: { share: 1 } }],
    };

    expect(simpleWorkloadFrom(workload)).toEqual({ source: "client", writeShare: 1 });
  });

  it("round-trips a ratio through the two classes it expands into", () => {
    const classes = classesForRatio("client", 0.3);
    const workload: WorkloadSpec = { rps: 2000, classes };

    expect(simpleWorkloadFrom(workload)).toEqual({ source: "client", writeShare: 0.3 });
  });

  it("mints the same two ids however the ratio moves, so re-splitting is idempotent", () => {
    const first = classesForRatio("client", 0.1).map((each) => each.id);
    const second = classesForRatio("client", 0.9).map((each) => each.id);

    expect(first).toEqual(second);
    expect(first).toEqual(["read", "write"]);
  });

  it("is not simple past two classes", () => {
    const workload: WorkloadSpec = {
      rps: 2000,
      classes: [
        { id: "read", label: "Reads", source: "client", kind: "read", rate: { share: 0.5 } },
        { id: "write", label: "Writes", source: "client", kind: "write", rate: { share: 0.3 } },
        { id: "batch", label: "Batch", source: "worker", rate: { rps: 500 } },
      ],
    };

    expect(simpleWorkloadFrom(workload)).toBeUndefined();
  });

  it("is not simple when both classes are the same kind", () => {
    const workload: WorkloadSpec = {
      rps: 2000,
      classes: [
        { id: "a", label: "A", source: "client", kind: "read", rate: { share: 0.5 } },
        { id: "b", label: "B", source: "client", kind: "read", rate: { share: 0.5 } },
      ],
    };

    expect(simpleWorkloadFrom(workload)).toBeUndefined();
  });

  it("is not simple when the two classes enter at different nodes", () => {
    // The exact case the open class array exists for — batch traffic entering
    // from a scheduler rather than the client — and it has to fall through to
    // the full editor rather than silently collapsing to one entry point.
    const workload: WorkloadSpec = {
      rps: 2000,
      classes: [
        { id: "read", label: "Reads", source: "client", kind: "read", rate: { share: 0.7 } },
        { id: "write", label: "Writes", source: "worker", kind: "write", rate: { share: 0.3 } },
      ],
    };

    expect(simpleWorkloadFrom(workload)).toBeUndefined();
  });

  it("is not simple when a class carries a fixed rate instead of a share", () => {
    const workload: WorkloadSpec = {
      rps: 2000,
      classes: [
        { id: "read", label: "Reads", source: "client", kind: "read", rate: { share: 0.7 } },
        { id: "write", label: "Writes", source: "client", kind: "write", rate: { rps: 300 } },
      ],
    };

    expect(simpleWorkloadFrom(workload)).toBeUndefined();
  });
});
