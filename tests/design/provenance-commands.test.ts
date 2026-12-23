import { CommandError } from "kzkt/design/command-result";
import { applyCommand, applyCommands } from "kzkt/design/commands";
import { describe, expect, it } from "vitest";

import type { Design, Edge, NodeInstance } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

const api = (extra: Partial<NodeInstance> = {}): NodeInstance => ({
  id: "api",
  componentId: "app-server",
  replicas: 3,
  params: { replicaCapacityRps: 400, serviceTimeMs: 12 },
  provenance: {
    replicaCapacityRps: { source: "derived" },
    serviceTimeMs: { source: "measured" },
    replicas: { source: "assumed" },
  },
  ...extra,
});

const call = (extra: Partial<Edge> = {}): Edge => ({
  id: "api-db",
  from: { nodeId: "api" },
  to: { nodeId: "db" },
  mode: "sync",
  fanout: 2,
  provenance: {
    from: { source: "assumed" },
    to: { source: "assumed" },
    mode: { source: "assumed" },
    fanout: { source: "measured" },
  },
  ...extra,
});

const design = (node: NodeInstance = api(), edge: Edge = call()): Design => ({
  title: "Marked",
  nodes: [node, { id: "db", componentId: "sql-store", replicas: 1 }],
  edges: [edge],
});

const nodeAfter = (start: Design, ...commands: Command[]): NodeInstance | undefined =>
  applyCommands(start, commands).design.nodes.find((each) => each.id === "api");

const edgeAfter = (start: Design, ...commands: Command[]): Edge | undefined =>
  applyCommands(start, commands).design.edges.find((each) => each.id === "api-db");

describe("an edit removes the provenance entry of the field that it changes", () => {
  it("removes the entry of a setting that a command writes, and keeps the others", () => {
    const edited = nodeAfter(design(), {
      op: "setParam",
      nodeId: "api",
      key: "serviceTimeMs",
      value: 20,
    });

    expect(edited?.provenance).toEqual({
      replicaCapacityRps: { source: "derived" },
      replicas: { source: "assumed" },
    });
  });

  it("removes the entry of a setting that a command clears", () => {
    const edited = nodeAfter(design(), {
      op: "unsetParam",
      nodeId: "api",
      key: "replicaCapacityRps",
    });

    expect(edited?.provenance).toEqual({
      serviceTimeMs: { source: "measured" },
      replicas: { source: "assumed" },
    });
  });

  it("removes the entry of the replica count", () => {
    const edited = nodeAfter(design(), { op: "setReplicas", nodeId: "api", replicas: 5 });

    expect(edited?.provenance).toEqual({
      replicaCapacityRps: { source: "derived" },
      serviceTimeMs: { source: "measured" },
    });
  });

  it("leaves no empty provenance behind when the last entry goes", () => {
    const start = design(api({ provenance: { serviceTimeMs: { source: "measured" } } }));
    const edited = nodeAfter(start, {
      op: "setParam",
      nodeId: "api",
      key: "serviceTimeMs",
      value: 20,
    });

    expect(edited).toBeDefined();
    expect(edited).not.toHaveProperty("provenance");
  });

  it("removes the entry of each field that an edge patch names", () => {
    const edited = edgeAfter(design(), {
      op: "patchEdge",
      edgeId: "api-db",
      patch: { mode: "async", timeoutMs: 200 },
    });

    expect(edited?.provenance).toEqual({
      from: { source: "assumed" },
      to: { source: "assumed" },
      fanout: { source: "measured" },
    });
  });

  it("removes the entry of an edge field that a patch clears", () => {
    const start = design(
      api(),
      call({ label: "reads", provenance: { label: { source: "assumed" } } }),
    );
    const edited = edgeAfter(start, {
      op: "patchEdge",
      edgeId: "api-db",
      patch: { label: undefined },
    });

    expect(edited).toBeDefined();
    expect(edited).not.toHaveProperty("provenance");
  });

  it("takes the provenance of a patch that names one, as it is", () => {
    const edited = edgeAfter(design(), {
      op: "patchEdge",
      edgeId: "api-db",
      patch: { mode: "async", provenance: { mode: { source: "measured" } } },
    });

    expect(edited?.provenance).toEqual({ mode: { source: "measured" } });
  });

  it("removes the entries of both ends when an edge reverses", () => {
    const edited = edgeAfter(design(), { op: "reverseEdge", edgeId: "api-db" });

    expect(edited?.from.nodeId).toBe("db");
    expect(edited?.provenance).toEqual({
      mode: { source: "assumed" },
      fanout: { source: "measured" },
    });
  });
});

describe("a command writes a provenance entry", () => {
  it("writes the source of one field of a node", () => {
    const marked = nodeAfter(design(), {
      op: "setProvenance",
      nodeId: "api",
      field: "concurrency",
      source: "measured",
    });

    expect(marked?.provenance?.concurrency).toEqual({ source: "measured" });
    expect(marked?.params).toEqual({ replicaCapacityRps: 400, serviceTimeMs: 12 });
  });

  it("writes an entry on a node that has none", () => {
    const { provenance, ...bare } = api();
    const marked = nodeAfter(design(bare), {
      op: "setProvenance",
      nodeId: "api",
      field: "serviceTimeMs",
      source: "measured",
    });

    expect(provenance).toBeDefined();
    expect(marked?.provenance).toEqual({ serviceTimeMs: { source: "measured" } });
  });

  it("removes one entry, and no other", () => {
    const cleared = nodeAfter(design(), {
      op: "unsetProvenance",
      nodeId: "api",
      field: "serviceTimeMs",
    });

    expect(cleared?.provenance).toEqual({
      replicaCapacityRps: { source: "derived" },
      replicas: { source: "assumed" },
    });
  });

  it("does nothing when the entry to remove is absent", () => {
    const start = design();

    expect(
      applyCommand(start, { op: "unsetProvenance", nodeId: "api", field: "concurrency" }).design,
    ).toEqual(start);
  });

  it("refuses a node that the design does not hold", () => {
    expect(() =>
      applyCommand(design(), {
        op: "setProvenance",
        nodeId: "ghost",
        field: "replicas",
        source: "measured",
      }),
    ).toThrow(CommandError);
  });
});

describe("an undo puts the entry back", () => {
  const roundTrip = (start: Design, command: Command): Design => {
    const forward = applyCommand(start, command);
    return applyCommand(forward.design, forward.inverse).design;
  };

  it.each<[string, Command]>([
    ["setParam", { op: "setParam", nodeId: "api", key: "serviceTimeMs", value: 20 }],
    ["unsetParam", { op: "unsetParam", nodeId: "api", key: "replicaCapacityRps" }],
    ["setReplicas", { op: "setReplicas", nodeId: "api", replicas: 5 }],
    ["patchEdge", { op: "patchEdge", edgeId: "api-db", patch: { mode: "async" } }],
    ["reverseEdge", { op: "reverseEdge", edgeId: "api-db" }],
    ["unsetProvenance", { op: "unsetProvenance", nodeId: "api", field: "replicas" }],
    [
      "setProvenance",
      { op: "setProvenance", nodeId: "api", field: "replicas", source: "measured" },
    ],
  ])("after %s", (_op, command) => {
    const start = design();

    expect(roundTrip(start, command)).toStrictEqual(start);
  });

  it("puts back the entry of a setting that holds its default", () => {
    const start = design(
      api({
        params: { replicaCapacityRps: 400 },
        provenance: { serviceTimeMs: { source: "measured" } },
      }),
    );

    expect(
      roundTrip(start, { op: "setParam", nodeId: "api", key: "serviceTimeMs", value: 20 }),
    ).toStrictEqual(start);
  });

  it("puts the entry back when the redo of an edit is undone", () => {
    const start = design();
    const edit: Command = { op: "setParam", nodeId: "api", key: "serviceTimeMs", value: 20 };

    const forward = applyCommand(start, edit);
    const undone = applyCommand(forward.design, forward.inverse);
    const redone = applyCommand(undone.design, undone.inverse);

    expect(redone.design).toStrictEqual(forward.design);
    expect(applyCommand(redone.design, redone.inverse).design).toStrictEqual(start);
  });
});
