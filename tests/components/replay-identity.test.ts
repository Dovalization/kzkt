import { toChangeset } from "kzkt/design/changeset";
import { getNodeDisplayName } from "kzkt/design/display-name";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { planRemoveSelection } from "@/board/interaction/keyboard-controls";
import { buildDesignFile, parseDesignFile } from "@/components/canvas/design-file";
import { components } from "@/components/canvas/registry";
import { mergeBeside } from "@/design/merge-beside";
import { createDesignStore } from "@/design/store";

import type { NodeLabelLookup } from "kzkt/design/changeset";
import type { Edge, EdgePatch } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

/**
 * "Replay mine" makes the edits of one side again on the version of the other. Where the other side
 * changed nothing, the result must be exactly the design that was there, or something was lost.
 * `replayOnto` does what the binding of a repository does with the two versions.
 */

const name: NodeLabelLookup = (nodeId, design) => getNodeDisplayName(nodeId, design, components);

type Store = ReturnType<typeof createDesignStore>;

const fileOf = (store: Store): string => {
  const { design, workload } = store.getState();
  return buildDesignFile(design, workload);
};

const replayOnto = (store: Store, text: string, baseText: string | undefined) => {
  const theirs = parseDesignFile(text);
  if (!theirs) throw new Error("theirs did not parse");
  const mine = store.getState();
  const base = parseDesignFile(baseText);
  const beside = mergeBeside(base, mine, theirs);
  const { replayed, dropped } = base
    ? store
        .getState()
        .replay(
          beside.design,
          beside.workload,
          toChangeset(base.design, mine.design, name, mine.workload.requestClasses, beside.design),
        )
    : store.getState().rebase(beside.design, beside.workload);
  return { replayed: [...beside.carried, ...replayed], dropped: [...beside.dropped, ...dropped] };
};

const open = (): Store => {
  const parsed = parseDesignFile(readFileSync("designs-template/shop.design.yaml", "utf8"));
  if (parsed?.workload === undefined) throw new Error("the template did not parse");
  const store = createDesignStore(parsed.design, parsed.workload);
  const { nodes, edges } = store.getState().design;
  const [n0, n1, n2] = nodes.map((node) => node.id);
  const [e0, e1] = edges.map((edge) => edge.id);
  if (!n0 || !n1 || !n2 || !e0 || !e1) throw new Error("the template is too small");

  const seed: Command[] = [
    {
      op: "setGroup",
      group: { id: "g1", label: "Zone", tags: ["deployment"], childIds: [n0, n1] },
    },
    {
      op: "setGroup",
      group: { id: "g2", label: "Inner", tags: [], childIds: [n1, n2], parentId: "g1" },
    },
    {
      op: "setEdgeRoute",
      edgeId: e0,
      route: { from: { side: "right", slot: 1 }, waypoints: [{ x: 10, y: 20 }] },
    },
    { op: "setEdgeRoute", edgeId: e1, route: { to: { side: "top" } } },
    { op: "setParam", nodeId: n0, key: "someFigure", value: 5 },
    { op: "setProvenance", nodeId: n0, field: "someFigure", source: "measured" },
    { op: "setProvenance", nodeId: n0, field: "replicas", source: "measured" },
    { op: "setProvenance", nodeId: n1, field: "componentId", source: "measured" },
    { op: "move", nodeId: n0, to: { x: 1, y: 2, layer: 3 } },
    { op: "setNodeLabel", nodeId: n1, label: "Named" },
    {
      op: "patchEdge",
      edgeId: e0,
      patch: { timeoutMs: 200, provenance: { timeoutMs: { source: "measured" } } },
    },
    { op: "setNodeNotes", nodeId: n1, notes: "line one\nline two" },
    { op: "setNodeOwners", nodeId: n2, owners: ["team-a"] },
    { op: "setRateLimit", nodeId: n2, rateLimitRps: 50 },
    { op: "setProvenance", nodeId: n2, field: "rateLimitRps", source: "measured" },
    { op: "setAutoscale", nodeId: n2, autoscale: { maxReplicas: 9, targetUtilisation: 0.6 } },
    { op: "setObserved", nodeId: n2, observed: { rps: 10, latencyP50Ms: 4 } },
  ];
  seed.forEach((command, index) => {
    store.getState().dispatch(command, `seed ${String(index)}`);
  });
  return store;
};

type Candidate = { name: string; run: (store: Store) => void };

const one = (label: string, command: Command): Candidate => ({
  name: label,
  run: (store) => {
    store.getState().dispatch(command, label);
  },
});

const many = (label: string, commands: Command[]): Candidate => ({
  name: label,
  run: (store) => {
    commands.forEach((command, index) => {
      store.getState().dispatch(command, `${label} ${String(index)}`);
    });
  },
});

const candidates = (store: Store): Candidate[] => {
  const { design, workload } = store.getState();
  const none = new Set<string>();
  const all = {
    nodes: new Set(design.nodes.map((node) => node.id)),
    edges: new Set(design.edges.map((edge) => edge.id)),
    groups: new Set((design.groups ?? []).map((group) => group.id)),
  };
  const batchOf = (label: string, selection: typeof all): Candidate[] => {
    const plan = planRemoveSelection(design, selection);
    return plan === undefined
      ? []
      : [one(label, { op: "batch", label: plan.label, commands: plan.commands })];
  };
  const [n0 = "", n1 = "", n2 = "", n3 = ""] = design.nodes.map((node) => node.id);
  const [e0 = "", e1 = ""] = design.edges.map((edge) => edge.id);
  const newNode = { id: "fresh", componentId: "cache", replicas: 2, label: "Fresh" };
  const newEdge = {
    id: "fresh-edge",
    from: { nodeId: n0 },
    to: { nodeId: "fresh" },
    mode: "sync" as const,
    fanout: 1,
  };
  const betweenOld = {
    id: "old-edge",
    from: { nodeId: n3 },
    to: { nodeId: n0 },
    mode: "async" as const,
    fanout: 2,
  };

  return [
    ...design.nodes.flatMap((node): Candidate[] => [
      one(`removeNode ${node.id}`, { op: "removeNode", nodeId: node.id }),
      one(`setComponent ${node.id}`, { op: "setComponent", nodeId: node.id, component: "cache" }),
      one(`setReplicas ${node.id}`, { op: "setReplicas", nodeId: node.id, replicas: 9 }),
      one(`unsetLayout ${node.id}`, { op: "unsetLayout", nodeId: node.id }),
      one(`move ${node.id}`, { op: "move", nodeId: node.id, to: { x: 777, y: 888 } }),
      one(`move+layer ${node.id}`, { op: "move", nodeId: node.id, to: { x: 5, y: 6, layer: 4 } }),
      one(`setParam ${node.id}`, { op: "setParam", nodeId: node.id, key: "someFigure", value: 6 }),
      one(`unsetParam ${node.id}`, { op: "unsetParam", nodeId: node.id, key: "someFigure" }),
      one(`setProvenance ${node.id}`, {
        op: "setProvenance",
        nodeId: node.id,
        field: "replicas",
        source: "assumed",
      }),
      one(`unsetProvenance ${node.id}`, {
        op: "unsetProvenance",
        nodeId: node.id,
        field: "replicas",
      }),
      one(`unsetRateLimit ${node.id}`, { op: "unsetRateLimit", nodeId: node.id }),
      one(`setRateLimit ${node.id}`, { op: "setRateLimit", nodeId: node.id, rateLimitRps: 75 }),
      one(`unsetAutoscale ${node.id}`, { op: "unsetAutoscale", nodeId: node.id }),
      one(`setAutoscale ${node.id}`, {
        op: "setAutoscale",
        nodeId: node.id,
        autoscale: { maxReplicas: 12 },
      }),
      one(`setObserved{} ${node.id}`, { op: "setObserved", nodeId: node.id, observed: {} }),
      one(`setObserved ${node.id}`, {
        op: "setObserved",
        nodeId: node.id,
        observed: { rps: 3, latencyP99Ms: 40 },
      }),
      one(`setNodeLabel ${node.id}`, { op: "setNodeLabel", nodeId: node.id, label: "Other name" }),
      one(`unsetNodeLabel ${node.id}`, { op: "unsetNodeLabel", nodeId: node.id }),
      one(`setNodeNotes ${node.id}`, { op: "setNodeNotes", nodeId: node.id, notes: "a note" }),
      one(`unsetNodeNotes ${node.id}`, { op: "unsetNodeNotes", nodeId: node.id }),
      one(`setNodeOwners ${node.id}`, {
        op: "setNodeOwners",
        nodeId: node.id,
        owners: ["team-b", "team-c"],
      }),
      one(`unsetNodeOwners ${node.id}`, { op: "unsetNodeOwners", nodeId: node.id }),
      ...batchOf(`delete selection {${node.id}}`, {
        nodes: new Set([node.id]),
        edges: none,
        groups: none,
      }),
    ]),
    ...design.edges.flatMap((edge): Candidate[] => [
      one(`removeEdge ${edge.id}`, { op: "removeEdge", edgeId: edge.id }),
      one(`reverseEdge ${edge.id}`, { op: "reverseEdge", edgeId: edge.id }),
      one(`unsetEdgeRoute ${edge.id}`, { op: "unsetEdgeRoute", edgeId: edge.id }),
      one(`setEdgeRoute ${edge.id}`, {
        op: "setEdgeRoute",
        edgeId: edge.id,
        route: {
          from: { side: "bottom", slot: 2 },
          to: { side: "left" },
          waypoints: [{ x: 3, y: 4 }],
        },
      }),
      one(`patchEdge ${edge.id}`, {
        op: "patchEdge",
        edgeId: edge.id,
        patch: { timeoutMs: 123, mode: "async" },
      }),
      one(`patchEdge rich ${edge.id}`, {
        op: "patchEdge",
        edgeId: edge.id,
        patch: {
          retry: { attempts: 3, backoff: "exponential", jitter: true },
          circuitBreaker: { openShare: 0.2 },
          fallback: "stale-cache",
          awaited: true,
          networkMs: 12,
          trafficShare: 0.5,
          notes: "edge note",
          label: "edge label",
          provenance: { timeoutMs: { source: "measured" } },
        },
      }),
      one(`patchEdge clear ${edge.id}`, {
        op: "patchEdge",
        edgeId: edge.id,
        patch: { timeoutMs: undefined, retry: undefined, label: undefined, carries: undefined },
      }),
      one(`patchEdge ports ${edge.id}`, {
        op: "patchEdge",
        edgeId: edge.id,
        patch: { from: { nodeId: edge.from.nodeId, port: "out-2" } },
      }),
    ]),
    one("removeGroup g1", { op: "removeGroup", groupId: "g1" }),
    one("removeGroup g2", { op: "removeGroup", groupId: "g2" }),
    one("setGroup g1 changed", {
      op: "setGroup",
      group: {
        id: "g1",
        label: "Zone 2",
        tags: ["trust-zone"],
        childIds: [n0],
        owners: ["team-z"],
      },
    }),
    one("setGroup new g3", {
      op: "setGroup",
      group: { id: "g3", label: "New", tags: [], childIds: [n3] },
    }),
    one("setGroup new g3 under g2", {
      op: "setGroup",
      group: { id: "g3", label: "New", tags: [], childIds: [n3], parentId: "g2" },
    }),
    one("setTitle", { op: "setTitle", title: "Mine" }),
    one("addNode with layout", {
      op: "addNode",
      node: newNode,
      layout: { x: 40, y: 50, layer: 2 },
    }),
    one("addNode no layout", { op: "addNode", node: newNode }),
    one("addNode at index 0", { op: "addNode", node: newNode, layout: { x: 40, y: 50 }, index: 0 }),
    many("addNode + edge", [
      { op: "addNode", node: newNode, layout: { x: 40, y: 50 } },
      { op: "addEdge", edge: newEdge },
    ]),
    many("addNode + edge + ROUTE of the new edge", [
      { op: "addNode", node: newNode, layout: { x: 40, y: 50 } },
      { op: "addEdge", edge: newEdge },
      {
        op: "setEdgeRoute",
        edgeId: "fresh-edge",
        route: { from: { side: "top" }, waypoints: [{ x: 9, y: 9 }] },
      },
    ]),
    many("addNode + group that holds it", [
      { op: "addNode", node: newNode, layout: { x: 40, y: 50 } },
      {
        op: "setGroup",
        group: { id: "g9", label: "With fresh", tags: [], childIds: ["fresh", n3] },
      },
    ]),
    one("addEdge between old nodes", { op: "addEdge", edge: betweenOld }),
    many("addEdge between old nodes + ROUTE", [
      { op: "addEdge", edge: betweenOld },
      { op: "setEdgeRoute", edgeId: "old-edge", route: { to: { side: "bottom", slot: 1 } } },
    ]),
    many("reverseEdge + route", [
      { op: "reverseEdge", edgeId: e0 },
      { op: "setEdgeRoute", edgeId: e0, route: { from: { side: "left" } } },
    ]),
    many("remove edge, add it again with the same id and other ends", [
      { op: "removeEdge", edgeId: e1 },
      {
        op: "addEdge",
        edge: { id: e1, from: { nodeId: n2 }, to: { nodeId: n0 }, mode: "sync", fanout: 1 },
      },
    ]),
    many("remove node, add it again with the same id", [
      { op: "removeNode", nodeId: n1 },
      {
        op: "addNode",
        node: { id: n1, componentId: "queue", replicas: 1 },
        layout: { x: 1, y: 1 },
      },
    ]),
    many("setReplicas + its provenance", [
      { op: "setReplicas", nodeId: n0, replicas: 8 },
      { op: "setProvenance", nodeId: n0, field: "replicas", source: "measured" },
    ]),
    many("a param with its source again", [
      { op: "setParam", nodeId: n0, key: "someFigure", value: 77 },
      { op: "setProvenance", nodeId: n0, field: "someFigure", source: "measured" },
    ]),
    many("a component with its source again", [
      { op: "setComponent", nodeId: n1, component: "queue" },
      { op: "setProvenance", nodeId: n1, field: "componentId", source: "measured" },
    ]),
    many("a rate limit with its source again", [
      { op: "setRateLimit", nodeId: n2, rateLimitRps: 75 },
      { op: "setProvenance", nodeId: n2, field: "rateLimitRps", source: "measured" },
    ]),
    one("a figure of an edge with its source again", {
      op: "patchEdge",
      edgeId: e0,
      patch: { timeoutMs: 321, provenance: { timeoutMs: { source: "measured" } } },
    }),
    many("setParam + unsetProvenance of it", [
      { op: "setParam", nodeId: n0, key: "someFigure", value: 77 },
      { op: "unsetProvenance", nodeId: n0, field: "someFigure" },
    ]),
    {
      name: "traffic: total rate",
      run: (store) => {
        store.getState().setWorkload({ ...workload, rps: 4321 });
      },
    },
    {
      name: "traffic: a class added",
      run: (store) => {
        const [first] = workload.requestClasses;
        if (!first) throw new Error("no class");
        store.getState().setWorkload({
          ...workload,
          requestClasses: [
            ...workload.requestClasses,
            { ...first, id: "added-class", label: "Added" },
          ],
        });
      },
    },
    ...batchOf("delete everything selected", all),
    ...batchOf("delete all nodes", { nodes: all.nodes, edges: none, groups: none }),
    ...batchOf(`delete pair {${n0}, ${n1}}`, {
      nodes: new Set([n0, n1]),
      edges: none,
      groups: none,
    }),
    ...batchOf(`delete pair {${n2}, ${n3}}`, {
      nodes: new Set([n2, n3]),
      edges: none,
      groups: none,
    }),
  ];
};

const listFaults = (label: string): string[] => {
  const store = open();
  const baseText = fileOf(store);
  const candidate = candidates(store).find((each) => each.name === label);
  if (candidate === undefined) throw new Error(`There is no edit ${label}.`);
  candidate.run(store);
  const mineText = fileOf(store);

  const { dropped } = replayOnto(store, baseText, baseText);
  const resultLines = fileOf(store).split("\n");
  return [
    ...dropped,
    ...mineText.split("\n").filter((line) => !resultLines.includes(line)),
    ...(fileOf(store) === mineText ? [] : ["The two files differ."]),
  ];
};

describe("my edits, made again on a version that changed nothing", () => {
  const names = candidates(open()).map((candidate) => candidate.name);

  it("are many", () => {
    expect(names.length).toBeGreaterThan(150);
  });

  it.each(names.map((name) => [name]))("give my design: %s", (name) => {
    expect(listFaults(name)).toEqual([]);
  });
});

describe("my edits of an edge, made again on a version that changed the same edge", () => {
  const MEASURED = { source: "measured" } as const;

  /** Both sides start from an edge with a measured timeout and a measured network time. */
  const replayEdge = (theirPatch: EdgePatch, myPatch: EdgePatch): Edge => {
    const store = open();
    const edgeId = store.getState().design.edges[0]?.id ?? "";
    const patchBy = (patch: EdgePatch) => {
      store.getState().dispatch({ op: "patchEdge", edgeId, patch }, "patched");
    };
    patchBy({
      timeoutMs: 200,
      networkMs: 5,
      provenance: { timeoutMs: MEASURED, networkMs: MEASURED },
    });
    const baseText = fileOf(store);
    patchBy(theirPatch);
    const theirText = fileOf(store);
    const base = parseDesignFile(baseText);
    if (base === undefined) throw new Error("The base did not parse.");
    store.getState().load(base.design, base.workload);
    patchBy(myPatch);

    replayOnto(store, theirText, baseText);
    const edge = store.getState().design.edges.find(({ id }) => id === edgeId);
    if (edge === undefined) throw new Error("The edge is gone.");
    return edge;
  };

  it("give their figure no source that they did not give it", () => {
    const edge = replayEdge(
      { timeoutMs: 900 },
      { networkMs: 7, provenance: { timeoutMs: MEASURED, networkMs: MEASURED } },
    );

    expect(edge).toMatchObject({ timeoutMs: 900, networkMs: 7 });
    expect(edge.provenance).toEqual({ networkMs: MEASURED });
  });

  it("leave a source that they gave to another figure", () => {
    const marked = { timeoutMs: MEASURED, networkMs: MEASURED, fanout: MEASURED };
    expect(
      replayEdge(
        { provenance: marked },
        { networkMs: 7, provenance: { timeoutMs: MEASURED, networkMs: MEASURED } },
      ).provenance,
    ).toEqual(marked);
  });

  it("change no source where mine changed only the label", () => {
    const marked = { timeoutMs: MEASURED, networkMs: MEASURED, fanout: MEASURED };
    const edge = replayEdge({ timeoutMs: 900, provenance: marked }, { label: "Mine" });

    expect(edge).toMatchObject({ timeoutMs: 900, label: "Mine", provenance: marked });
  });

  it("take away the source that I took away, and no other", () => {
    const edge = replayEdge({ timeoutMs: 900 }, { provenance: { timeoutMs: MEASURED } });

    expect(edge.timeoutMs).toBe(900);
    expect(edge.provenance).toBeUndefined();
  });
});
