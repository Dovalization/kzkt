import { applyCommand } from "kzkt/design/commands";
import { diffDesigns } from "kzkt/design/diff";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { describeChanges } from "@/components/canvas/describe-changes";

import type { Design } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

const COMPONENTS = buildComponentRegistry();

const MEASURED: Design = {
  title: "Measured",
  nodes: [
    {
      id: "api",
      componentId: "app-server",
      replicas: 3,
      label: "Orders",
      params: { replicaCapacityRps: 400 },
      provenance: { replicaCapacityRps: { source: "measured" } },
    },
  ],
  edges: [],
};

const linesAfter = (command: Command): string[] => {
  const after = applyCommand(MEASURED, command).design;
  return describeChanges(diffDesigns(MEASURED, after), MEASURED, after, COMPONENTS, []);
};

describe("describeChanges, on the source of a figure", () => {
  it("names a source that a user wrote", () => {
    expect(
      linesAfter({ op: "setProvenance", nodeId: "api", field: "replicas", source: "measured" }),
    ).toEqual(["Orders replicas: measured"]);
  });

  it("says that the import inferred a figure, and not the key of the file", () => {
    expect(
      linesAfter({ op: "setProvenance", nodeId: "api", field: "replicas", source: "assumed" }),
    ).toEqual(["Orders replicas: inferred by the import"]);
  });

  it("names a source that a user removed", () => {
    expect(
      linesAfter({ op: "unsetProvenance", nodeId: "api", field: "replicaCapacityRps" }),
    ).toEqual(["Orders replicaCapacityRps: no longer measured"]);
  });

  it("names each observed figure that a node now holds", () => {
    expect(
      linesAfter({ op: "setObserved", nodeId: "api", observed: { rps: 8.75, latencyP99Ms: 95.9 } }),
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

    expect(
      describeChanges(diffDesigns(observed, cleared), observed, cleared, COMPONENTS, []),
    ).toEqual(["Orders — observed figures removed"]);
  });

  it("names both components when a node becomes a different one", () => {
    expect(linesAfter({ op: "setComponent", nodeId: "api", component: "cache" })).toEqual([
      "Orders — App server → Cache",
    ]);
  });

  it("gives one line for a typed figure, and not a second for the source that it lost", () => {
    expect(
      linesAfter({ op: "setParam", nodeId: "api", key: "replicaCapacityRps", value: 900 }),
    ).toEqual(["Orders replicaCapacityRps 400 → 900"]);
  });
});

describe("describeChanges, on a node's notes", () => {
  it("says that notes were added, and not what they say", () => {
    expect(linesAfter({ op: "setNodeNotes", nodeId: "api", notes: "From the load test" })).toEqual([
      "Orders — notes added",
    ]);
  });

  it("says that notes changed or were cleared", () => {
    const noted = applyCommand(MEASURED, {
      op: "setNodeNotes",
      nodeId: "api",
      notes: "From the load test",
    }).design;
    const rewritten = applyCommand(noted, {
      op: "setNodeNotes",
      nodeId: "api",
      notes: "From the dashboard",
    }).design;
    const cleared = applyCommand(noted, { op: "unsetNodeNotes", nodeId: "api" }).design;

    expect(
      describeChanges(diffDesigns(noted, rewritten), noted, rewritten, COMPONENTS, []),
    ).toEqual(["Orders — notes changed"]);
    expect(describeChanges(diffDesigns(noted, cleared), noted, cleared, COMPONENTS, [])).toEqual([
      "Orders — notes cleared",
    ]);
  });
});

describe("a change of what is switched off", () => {
  it("is named by the rule's title, at its place", () => {
    const after = {
      ...MEASURED,
      ignore: [{ rule: "cache.is-the-store" }, { rule: "capacity.at-limit", at: "api" }],
    };

    expect(describeChanges(diffDesigns(MEASURED, after), MEASURED, after, COMPONENTS, [])).toEqual([
      "ignored Cache used as the only store",
      "ignored Node at its limit for Orders",
    ]);
    expect(
      describeChanges(diffDesigns(after, MEASURED), after, MEASURED, COMPONENTS, []),
    ).toContain("stopped ignoring Cache used as the only store");
  });
});
