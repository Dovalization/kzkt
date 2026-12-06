import { applyCommand } from "kzkt/design/commands";
import { diffDesigns } from "kzkt/design/diff";
import { loadComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { describeChanges } from "@/components/canvas/describe-changes";

import type { Design } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

const COMPONENTS = loadComponentRegistry();

const MEASURED: Design = {
  schema: "sdc/design@1",
  title: "Measured",
  nodes: [
    {
      id: "api",
      component: "compute.app_server",
      replicas: 3,
      label: "Orders",
      params: { rpsPerReplica: 400 },
      provenance: { rpsPerReplica: { source: "measured" } },
    },
  ],
  edges: [],
};

const linesAfter = (command: Command): string[] => {
  const after = applyCommand(MEASURED, command).design;
  return describeChanges(diffDesigns(MEASURED, after), MEASURED, after, COMPONENTS);
};

describe("describeChanges, on the source of a figure", () => {
  it("names a source that a user wrote", () => {
    expect(
      linesAfter({ op: "setProvenance", nodeId: "api", field: "replicas", source: "measured" }),
    ).toEqual(["Orders replicas — measured"]);
  });

  it("names a source that a user removed", () => {
    expect(linesAfter({ op: "unsetProvenance", nodeId: "api", field: "rpsPerReplica" })).toEqual([
      "Orders rpsPerReplica — no longer measured",
    ]);
  });

  it("names each observed figure that a node now holds", () => {
    expect(
      linesAfter({ op: "setObserved", nodeId: "api", observed: { rps: 8.75, p99Ms: 95.9 } }),
    ).toEqual(["Orders — observed 8.75 rps, p99 95.9 ms"]);
  });

  it("says that the observed figures of a node went", () => {
    const observed = applyCommand(MEASURED, {
      op: "setObserved",
      nodeId: "api",
      observed: { rps: 8.75 },
    }).design;
    const cleared = applyCommand(observed, {
      op: "setObserved",
      nodeId: "api",
      observed: {},
    }).design;

    expect(describeChanges(diffDesigns(observed, cleared), observed, cleared, COMPONENTS)).toEqual([
      "Orders — observed figures removed",
    ]);
  });

  it("names both components when a node becomes a different one", () => {
    expect(linesAfter({ op: "setComponent", nodeId: "api", component: "cache.redis" })).toEqual([
      "Orders — App Server → Cache",
    ]);
  });

  it("gives one line for a typed figure, and not a second for the source that it lost", () => {
    expect(linesAfter({ op: "setParam", nodeId: "api", key: "rpsPerReplica", value: 900 })).toEqual(
      ["Orders rpsPerReplica 400 → 900"],
    );
  });
});
