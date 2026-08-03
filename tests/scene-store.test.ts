import { describe, expect, it } from "vitest";

import { canonicalSceneForm } from "@/engine/content-hash";
import { createDefaultWorkload } from "@/engine/workload";
import { canRedo, canUndo, createSceneStore, sceneAt } from "@/store/scene-store";

import type { Command, Edge, NodeInstance, Scene } from "@/engine/schema";

/**
 * The store drives headlessly — no React, no canvas. That is the point of
 * building on `zustand/vanilla` rather than `create`, and this suite is the
 * evidence it holds.
 */

const node = (id: string): NodeInstance => ({ id, component: "compute.app_server", replicas: 1 });

const edge = (id: string, from: string, to: string): Edge => ({
  id,
  from: { node: from },
  to: { node: to },
  mode: "sync",
  fanout: { byClass: { default: 1 } },
});

const chain = (): Scene => ({
  schema: "sdc/scene@1",
  id: "scene-1",
  title: "Chain",
  nodes: [{ id: "client", component: "traffic.client", replicas: 1 }, node("api")],
  edges: [edge("client-api", "client", "api")],
});

/** A pinned clock: `HistoryEntry.at` is the only non-determinism in here. */
const store = (scene: Scene = chain()) =>
  createSceneStore(scene, createDefaultWorkload("client"), {
    now: () => "2026-01-01T00:00:00.000Z",
  });

const scale = (replicas: number): Command => ({ op: "setReplicas", nodeId: "api", replicas });

describe("dispatch", () => {
  it("applies the command and records what it was for", () => {
    const scene = store();
    scene.getState().dispatch(scale(4), "scaled api to 4");

    expect(scene.getState().scene.nodes.find((each) => each.id === "api")?.replicas).toBe(4);
    expect(scene.getState().history).toHaveLength(1);
    expect(scene.getState().history[0]?.label).toBe("scaled api to 4");
    expect(scene.getState().history[0]?.seq).toBe(1);
  });

  it("notifies subscribers, which is how the renderer hears about edits", () => {
    const scene = store();
    const seen: number[] = [];
    scene.subscribe((state) => seen.push(state.scene.nodes.length));

    scene.getState().dispatch({ op: "addNode", node: node("cache") }, "added cache");

    expect(seen).toEqual([3]);
  });
});

describe("coalescing", () => {
  const drag = (target: ReturnType<typeof store>, key: string, to: number) => {
    target.getState().dispatch({ op: "move", nodeId: "api", to: { x: to, y: 0 } }, "moved node", {
      coalesceKey: key,
    });
  };

  it("folds a whole drag into one history entry", () => {
    // Found in the browser: a single drag left an entry per frame, so undoing
    // one drag took five presses. A drag is one edit.
    const scene = store();
    [10, 20, 30, 40].forEach((x) => {
      drag(scene, "drag-1", x);
    });

    expect(scene.getState().history).toHaveLength(1);
    expect(scene.getState().scene.layout?.api).toEqual({ x: 40, y: 0 });
  });

  it("undoes the whole drag at once, back to where it started", () => {
    const scene = store();
    scene.getState().dispatch({ op: "move", nodeId: "api", to: { x: 5, y: 5 } }, "placed");
    [10, 20, 30].forEach((x) => {
      drag(scene, "drag-1", x);
    });

    scene.getState().undo();

    expect(scene.getState().scene.layout?.api).toEqual({ x: 5, y: 5 });
  });

  it("keeps two drags of the same node apart", () => {
    const scene = store();
    drag(scene, "drag-1", 10);
    drag(scene, "drag-2", 20);

    expect(scene.getState().history).toHaveLength(2);
  });

  it("does not fold across an unkeyed command in between", () => {
    const scene = store();
    drag(scene, "drag-1", 10);
    scene.getState().dispatch(scale(4), "scaled");
    drag(scene, "drag-1", 20);

    expect(scene.getState().history).toHaveLength(3);
  });
});

describe("load", () => {
  it("re-points a workload whose source is not in the incoming scene", () => {
    // Found in the browser: the store is built with a workload aimed at the
    // seed scene's node, then a restored draft replaces the scene underneath
    // it. The dangling source injected no traffic at all, which reads as a
    // broken solver rather than a broken reference.
    const scene = store();
    const other: Scene = {
      schema: "sdc/scene@1",
      id: "scene-2",
      title: "Other",
      nodes: [{ id: "elsewhere", component: "traffic.client", replicas: 1 }],
      edges: [],
    };

    scene.getState().load(other);

    expect(scene.getState().workload.classes[0]?.source).toBe("elsewhere");
  });

  it("leaves a workload alone when its source still resolves", () => {
    const scene = store();
    const before = scene.getState().workload;

    scene.getState().load(chain());

    expect(scene.getState().workload).toBe(before);
  });

  it("takes an incoming workload over the one already here", () => {
    const scene = store();

    scene.getState().load(chain(), { rps: 7500, classes: [] });

    expect(scene.getState().workload.rps).toBe(7500);
  });

  it("re-points an INCOMING workload too, not just the resident one", () => {
    // An incoming workload used to be taken verbatim, which was safe only
    // while no storage path carried one. Both do now, so a design saved
    // before a node was deleted arrives naming it — and a dangling source
    // injects no traffic, the same silent failure the resident case fixes.
    const scene = store();

    scene.getState().load(chain(), {
      rps: 2000,
      classes: [{ id: "default", label: "User traffic", source: "deleted", rate: { share: 1 } }],
    });

    expect(scene.getState().workload.classes[0]?.source).toBe(chain().nodes[0]?.id);
  });
});

describe("sceneAt", () => {
  /**
   * Undo was its only caller since Phase 1, so what it does at an arbitrary
   * cursor was implied by one walk backwards and never asserted. The history
   * rail reads it at every point at once.
   */
  it("reconstructs the scene at any point in the log", () => {
    const scene = store();
    [2, 5, 9].forEach((replicas, index) => {
      scene.getState().dispatch(scale(replicas), `scaled to ${replicas.toString()}`, {
        // Distinct keys, or the three fold into one entry.
        coalesceKey: `step-${index.toString()}`,
      });
    });

    const state = scene.getState();

    expect(sceneAt(state, -1).nodes[1]?.replicas).toBe(1);
    expect(sceneAt(state, 0).nodes[1]?.replicas).toBe(2);
    expect(sceneAt(state, 1).nodes[1]?.replicas).toBe(5);
    expect(sceneAt(state, 2).nodes[1]?.replicas).toBe(9);
  });

  it("agrees with the live scene at the tip", () => {
    const scene = store();
    scene.getState().dispatch(scale(7), "scaled");

    const state = scene.getState();

    // The property the rail depends on: replaying to the cursor and holding the
    // scene are the same answer, or "now" would render differently from the
    // last entry beside it.
    expect(canonicalSceneForm(sceneAt(state, state.cursor))).toBe(canonicalSceneForm(state.scene));
  });

  it("replays from the nearest snapshot rather than from the base", () => {
    // Snapshots land every 50 entries and exist to bound replay. Crossing one
    // is the case where an off-by-one in which side `snapshot` falls on would
    // show up — every scene after it would be one command behind.
    const scene = store();
    Array.from({ length: 60 }, (_, index) => index).forEach((index) => {
      scene
        .getState()
        .dispatch(scale(index + 1), "scaled", { coalesceKey: `s${index.toString()}` });
    });

    const state = scene.getState();
    const snapshotAt = state.history.findIndex((entry) => entry.snapshot !== undefined);

    expect(snapshotAt).toBeGreaterThanOrEqual(0);
    expect(sceneAt(state, snapshotAt).nodes[1]?.replicas).toBe(snapshotAt + 1);
    expect(sceneAt(state, snapshotAt + 1).nodes[1]?.replicas).toBe(snapshotAt + 2);
  });
});

describe("undo", () => {
  it("puts the scene back exactly", () => {
    const scene = store();
    const before = canonicalSceneForm(scene.getState().scene);

    scene.getState().dispatch(scale(9), "scaled api");
    scene.getState().undo();

    expect(canonicalSceneForm(scene.getState().scene)).toBe(before);
  });

  it("restores what a cascading delete took with it", () => {
    // The case an inverse-op undo has to carry state for: removing a node
    // deletes its edges, and replay brings them back without the command
    // having recorded them.
    const scene = store();
    const before = canonicalSceneForm(scene.getState().scene);

    scene.getState().dispatch({ op: "removeNode", nodeId: "api" }, "removed api");
    expect(scene.getState().scene.edges).toEqual([]);

    scene.getState().undo();

    expect(canonicalSceneForm(scene.getState().scene)).toBe(before);
  });

  it("walks back through several commands one at a time", () => {
    const scene = store();
    [1, 2, 3].forEach((replicas) => scene.getState().dispatch(scale(replicas), `scaled`));

    scene.getState().undo();
    expect(scene.getState().scene.nodes.find((each) => each.id === "api")?.replicas).toBe(2);

    scene.getState().undo();
    expect(scene.getState().scene.nodes.find((each) => each.id === "api")?.replicas).toBe(1);
  });

  it("does nothing at the start of history", () => {
    const scene = store();
    const before = canonicalSceneForm(scene.getState().scene);

    scene.getState().undo();
    scene.getState().undo();

    expect(canonicalSceneForm(scene.getState().scene)).toBe(before);
    expect(scene.getState().cursor).toBe(-1);
    expect(canUndo(scene.getState())).toBe(false);
  });
});

describe("redo", () => {
  it("returns the scene it undid", () => {
    const scene = store();
    scene.getState().dispatch(scale(7), "scaled api");
    const after = canonicalSceneForm(scene.getState().scene);

    scene.getState().undo();
    scene.getState().redo();

    expect(canonicalSceneForm(scene.getState().scene)).toBe(after);
    expect(canRedo(scene.getState())).toBe(false);
  });

  it("does nothing at the end of history", () => {
    const scene = store();
    scene.getState().dispatch(scale(7), "scaled api");
    scene.getState().redo();

    expect(scene.getState().cursor).toBe(0);
  });

  it("is discarded by an edit made after an undo", () => {
    const scene = store();
    scene.getState().dispatch(scale(2), "scaled to 2");
    scene.getState().dispatch(scale(3), "scaled to 3");
    scene.getState().undo();
    scene.getState().dispatch(scale(8), "scaled to 8");

    expect(canRedo(scene.getState())).toBe(false);
    expect(scene.getState().history.map((entry) => entry.label)).toEqual([
      "scaled to 2",
      "scaled to 8",
    ]);
  });
});

describe("snapshots", () => {
  const longSession = () => {
    const scene = store();
    Array.from({ length: 120 }, (_, index) =>
      scene.getState().dispatch(scale(index + 1), `scaled to ${index + 1}`),
    );
    return scene;
  };

  it("lands every fiftieth entry, so replay does not restart from the base", () => {
    const withSnapshot = longSession()
      .getState()
      .history.filter((entry) => entry.snapshot !== undefined)
      .map((entry) => entry.seq);

    expect(withSnapshot).toEqual([50, 100]);
  });

  it("replays correctly across one", () => {
    // The off-by-one this design invites: `snapshot` holds the scene AFTER its
    // own command, so replay must apply everything strictly after it. Read the
    // other way, every scene past entry 50 comes back one command stale.
    const scene = longSession();
    scene.getState().undo();

    expect(scene.getState().scene.nodes.find((each) => each.id === "api")?.replicas).toBe(119);
  });

  it("replays correctly back to before the first one", () => {
    const scene = longSession();
    Array.from({ length: 100 }, () => scene.getState().undo());

    expect(scene.getState().scene.nodes.find((each) => each.id === "api")?.replicas).toBe(20);
  });
});

describe("the dirty set", () => {
  it("accumulates until it is taken", () => {
    const scene = store();
    scene.getState().dispatch(scale(2), "scaled api");
    scene.getState().dispatch({ op: "addNode", node: node("cache") }, "added cache");

    expect([...scene.getState().dirty.nodes].sort()).toEqual(["api", "cache"]);
  });

  it("empties when taken, so the next frame starts clean", () => {
    const scene = store();
    scene.getState().dispatch(scale(2), "scaled api");

    expect([...scene.getState().takeDirty().nodes]).toEqual(["api"]);
    expect([...scene.getState().dirty.nodes]).toEqual([]);
  });

  it("marks what an undo brings back, not just what it removes", () => {
    const scene = store();
    scene.getState().dispatch({ op: "removeNode", nodeId: "api" }, "removed api");
    scene.getState().takeDirty();

    scene.getState().undo();

    const dirty = scene.getState().takeDirty();
    expect([...dirty.nodes].sort()).toEqual(["api", "client"]);
    expect([...dirty.edges]).toEqual(["client-api"]);
  });
});

describe("load", () => {
  const other = (): Scene => ({
    schema: "sdc/scene@1",
    id: "scene-2",
    title: "Other",
    nodes: [node("worker")],
    edges: [],
  });

  it("drops a history that would no longer apply", () => {
    const scene = store();
    scene.getState().dispatch(scale(3), "scaled api");
    scene.getState().load(other());

    expect(scene.getState().history).toEqual([]);
    expect(scene.getState().cursor).toBe(-1);
    expect(canUndo(scene.getState())).toBe(false);
  });

  it("dirties the outgoing scene as well as the incoming one", () => {
    const scene = store();
    scene.getState().takeDirty();
    scene.getState().load(other());

    expect([...scene.getState().dirty.nodes].sort()).toEqual(["api", "client", "worker"]);
  });
});
