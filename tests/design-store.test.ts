import { describe, expect, it, vi } from "vitest";

import { canonicalDesignForm } from "@/design/canonical-form";
import { applyCommands } from "@/design/commands";
import { normaliseParamCommand } from "@/design/param-command";
import {
  canRedo,
  canUndo,
  createDesignStore,
  designAt,
  pendingHistory,
  pendingRelay,
} from "@/design/store";
import { loadComponentRegistry } from "@/registry/loader";
import { createDefaultWorkload } from "@/simulation/workload";

import type { Design, Edge, NodeInstance } from "@/design/design";
import type { Command, HistoryEntry } from "@/design/history";
import type { ComponentDef } from "@/registry/component";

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
  fanout: { bySegment: { default: 1 } },
});

const chain = (): Design => ({
  schema: "sdc/design@1",
  id: "design-1",
  title: "Chain",
  nodes: [{ id: "client", component: "traffic.client", replicas: 1 }, node("api")],
  edges: [edge("client-api", "client", "api")],
});

/** A pinned clock: `HistoryEntry.createdAt` is the only non-determinism in here. */
const store = (design: Design = chain()) =>
  createDesignStore(design, createDefaultWorkload("client"), {
    now: () => "2026-01-01T00:00:00.000Z",
  });

const scale = (replicas: number): Command => ({ op: "setReplicas", nodeId: "api", replicas });
/** A second target, for the cases that turn on two people editing different nodes. */
const scaleClient = (replicas: number): Command => ({
  op: "setReplicas",
  nodeId: "client",
  replicas,
});

/**
 * The real corpus, so normalisation runs against the defaults a contributor
 * actually authored. `compute.app_server` declares `serviceTimeMs` at 12 and
 * `concurrency` at 128.
 */
const COMPONENTS = loadComponentRegistry();

const normalisingStore = (design: Design = chain()) =>
  createDesignStore(design, createDefaultWorkload("client"), {
    now: () => "2026-01-01T00:00:00.000Z",
    components: COMPONENTS,
  });

const paramsOf = (store: ReturnType<typeof normalisingStore>, nodeId = "api") =>
  store.getState().design.nodes.find((each) => each.id === nodeId)?.params;

/**
 * Narrower than `Command` on purpose: `normaliseParamCommand` only accepts the
 * `setParam` arm, and every other use here widens to `Command` for free.
 */
const setParam = (key: string, value: number): Extract<Command, { op: "setParam" }> => ({
  op: "setParam",
  nodeId: "api",
  key,
  value,
});

/**
 * Invariant 3: params hold what the user touched, and a resolved default is
 * never written into a design. The inspector renders an untouched param as its
 * default, so retyping the shown value used to dispatch `setParam` with the
 * registry's own number — densifying the design and, because `params` is inside
 * the content hash, moving its identity on an edit that changed nothing.
 */
describe("param normalisation at dispatch", () => {
  it("records a value that differs from the default", () => {
    const design = normalisingStore();
    design.getState().dispatch(setParam("concurrency", 256), "set concurrency");

    expect(paramsOf(design)).toEqual({ concurrency: 256 });
    expect(design.getState().history).toHaveLength(1);
  });

  it("records nothing when the default is set on an untouched param", () => {
    const design = normalisingStore();
    design.getState().dispatch(setParam("concurrency", 128), "set concurrency");

    expect(paramsOf(design)).toBeUndefined();
    expect(design.getState().history).toHaveLength(0);
  });

  it("clears the key when the default is set back over a real value", () => {
    const design = normalisingStore();
    design.getState().dispatch(setParam("concurrency", 256), "set concurrency");
    design.getState().dispatch(setParam("concurrency", 128), "set concurrency");

    expect(paramsOf(design)).toBeUndefined();
    expect(design.getState().history.at(-1)?.command).toEqual({
      op: "unsetParam",
      nodeId: "api",
      key: "concurrency",
    });
  });

  it("leaves the other keys alone when it clears one", () => {
    const design = normalisingStore();
    design.getState().dispatch(setParam("concurrency", 256), "set concurrency");
    design.getState().dispatch(setParam("serviceTimeMs", 40), "set service time");
    design.getState().dispatch(setParam("concurrency", 128), "set concurrency");

    expect(paramsOf(design)).toEqual({ serviceTimeMs: 40 });
  });

  /**
   * The property that forced `unsetParam` to omit `params` rather than leave it
   * `{}`: an inverse has to land on a design deep-equal to the one before, and
   * an empty object where `undefined` was moves the content hash.
   */
  it("round-trips to a design with the identity it started with", () => {
    const design = normalisingStore();
    const before = canonicalDesignForm(design.getState().design);

    design.getState().dispatch(setParam("concurrency", 256), "set concurrency");
    expect(canonicalDesignForm(design.getState().design)).not.toBe(before);

    design.getState().dispatch(setParam("concurrency", 128), "set concurrency");
    expect(canonicalDesignForm(design.getState().design)).toBe(before);
  });

  it("does not normalise a text param, which has no default to compare against", () => {
    const design = normalisingStore();
    design
      .getState()
      .dispatch({ op: "setParam", nodeId: "api", key: "notes", value: "" }, "set notes");

    expect(paramsOf(design)).toEqual({ notes: "" });
  });
});

/**
 * The same corpus with one number moved, standing in for a contributor tuning a
 * default months after somebody's log was written.
 */
const withConcurrencyDefault = (value: number): ReadonlyMap<string, ComponentDef> => {
  const original = COMPONENTS.get("compute.app_server");
  if (!original) throw new Error("the corpus no longer has compute.app_server");

  return new Map(COMPONENTS).set("compute.app_server", {
    ...original,
    params: original.params.map((spec) =>
      spec.key === "concurrency" && spec.kind === "number" ? { ...spec, default: value } : spec,
    ),
  });
};

/**
 * Why normalisation lives at dispatch and not inside `applyCommand`
 * (`docs/MILESTONE-15.md` step 0), pinned rather than argued from the code.
 *
 * `applyCommand` is registry-free, so a command's effect is a pure function of
 * the document. Normalising at apply time would break that: the same log would
 * replay to a different design once a default moved underneath it, and Phase
 * 16's revert — which is a replay to a chosen point — would depend on when you
 * pressed it. The registry does drift; `REGISTRY_VERSION` exists because the
 * solve cache has to notice.
 */
describe("replay does not depend on the registry", () => {
  /** The spec a contributor left behind, at whatever default is in force. */
  const concurrencySpecAt = (value: number) =>
    withConcurrencyDefault(value)
      .get("compute.app_server")
      ?.params.find((spec) => spec.key === "concurrency");

  it("yields the same design after a default moves onto the recorded value", () => {
    const design = normalisingStore();
    // 256 differs from the authored default of 128, so the key is written.
    design.getState().dispatch(setParam("concurrency", 256), "set concurrency");

    const { base, history, design: authored } = design.getState();
    expect(paramsOf(design)).toEqual({ concurrency: 256 });

    const replayed = applyCommands(
      base,
      history.map((entry) => entry.command),
    ).design;

    expect(canonicalDesignForm(replayed)).toBe(canonicalDesignForm(authored));
    expect(replayed.nodes.find((each) => each.id === "api")?.params).toEqual({ concurrency: 256 });
  });

  /**
   * What the test above cannot show on its own, and the reason it is worth
   * having: `applyCommands` takes no registry, so there is nothing to inject
   * and nothing to make drift — which reads as a test that could not fail.
   *
   * This is the counterfactual that gives it teeth. `normaliseParamCommand` is
   * the rule itself, pure and taking the spec as an argument, so it can be
   * asked what it would decide with the drifted default in hand. It answers
   * `null` — write nothing — where the log says `setParam(256)`. That is the
   * divergence in one line: same log, same base, a design missing the key,
   * and a Phase 16 revert whose result depends on when you pressed it.
   *
   * The shipped design avoids it by WHERE this is called, not by what it does.
   */
  it("would have diverged had the same rule run at apply time", () => {
    const recorded = setParam("concurrency", 256);

    expect(normaliseParamCommand(recorded, concurrencySpecAt(128), chain())).toEqual(recorded);
    expect(normaliseParamCommand(recorded, concurrencySpecAt(256), chain())).toBeNull();
  });

  /**
   * The other half of the same decision. Normalisation is not gone, it has
   * moved to authoring time — so the registry in force decides what gets
   * WRITTEN, once, and the entry then means one thing for the life of the log.
   */
  it("records a different command when the default has already moved", () => {
    const drifted = createDesignStore(chain(), createDefaultWorkload("client"), {
      now: () => "2026-01-01T00:00:00.000Z",
      components: withConcurrencyDefault(256),
    });

    drifted.getState().dispatch(setParam("concurrency", 256), "set concurrency");

    expect(drifted.getState().history).toHaveLength(0);
    expect(
      drifted.getState().design.nodes.find((each) => each.id === "api")?.params,
    ).toBeUndefined();
  });
});

describe("dispatch", () => {
  it("applies the command and records what it was for", () => {
    const design = store();
    design.getState().dispatch(scale(4), "scaled api to 4");

    expect(design.getState().design.nodes.find((each) => each.id === "api")?.replicas).toBe(4);
    expect(design.getState().history).toHaveLength(1);
    expect(design.getState().history[0]?.label).toBe("scaled api to 4");
    expect(design.getState().history[0]?.logPosition).toBe(1);
  });

  it("notifies subscribers, which is how the renderer hears about edits", () => {
    const design = store();
    const seen: number[] = [];
    design.subscribe((state) => seen.push(state.design.nodes.length));

    design.getState().dispatch({ op: "addNode", node: node("cache") }, "added cache");

    expect(seen).toEqual([3]);
  });

  it("rejects a command that does not hold against the design, rather than crashing", () => {
    // `commands.ts` throws `CommandError` for exactly this — a stale node id,
    // the kind a race between two dispatches could produce. Uncaught, this
    // would propagate out of the event handler that called `dispatch` and
    // crash the whole page, the same way `FixUnreachable` once did
    // (`fix-preview.tsx`) before that got its own handling.
    const design = store();
    const designBefore = design.getState().design;
    const loggedError = vi.spyOn(console, "error").mockImplementation(() => {});
    const scaleAGhost: Command = { op: "setReplicas", nodeId: "ghost", replicas: 4 };

    expect(() => {
      design.getState().dispatch(scaleAGhost, "scaled a node that isn't there");
    }).not.toThrow();

    expect(design.getState().design).toBe(designBefore);
    expect(design.getState().history).toHaveLength(0);
    expect(loggedError).toHaveBeenCalledOnce();

    loggedError.mockRestore();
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
    const design = store();
    [10, 20, 30, 40].forEach((x) => {
      drag(design, "drag-1", x);
    });

    expect(design.getState().history).toHaveLength(1);
    expect(design.getState().design.layout?.api).toEqual({ x: 40, y: 0 });
  });

  // Also the property that made the folded entry's inverse free: it is
  // recomputed from that entry's pre-state, which is the design before the
  // whole gesture, so nothing has to remember the first command's inverse.
  it("undoes the whole drag at once, back to where it started", () => {
    const design = store();
    design.getState().dispatch({ op: "move", nodeId: "api", to: { x: 5, y: 5 } }, "placed");
    [10, 20, 30].forEach((x) => {
      drag(design, "drag-1", x);
    });

    design.getState().undo();

    expect(design.getState().design.layout?.api).toEqual({ x: 5, y: 5 });
  });

  it("keeps two drags of the same node apart", () => {
    const design = store();
    drag(design, "drag-1", 10);
    drag(design, "drag-2", 20);

    expect(design.getState().history).toHaveLength(2);
  });

  it("does not fold across an unkeyed command in between", () => {
    const design = store();
    drag(design, "drag-1", 10);
    design.getState().dispatch(scale(4), "scaled");
    drag(design, "drag-1", 20);

    expect(design.getState().history).toHaveLength(3);
  });

  /**
   * What replaced `isAtHistoryTip`. The old guard was about a cursor sitting
   * behind entries still in the array; with nothing to sit behind, the risk is
   * the opposite one — the last entry is now an UNDO, and folding a drag into
   * it would rewrite a reversal as a move. `undo` clearing `coalesceKey` is
   * what stops it.
   */
  it("does not fold into an undo entry, even under the same gesture key", () => {
    const design = store();
    drag(design, "drag-1", 10);
    design.getState().undo();
    drag(design, "drag-1", 20);

    expect(design.getState().history).toHaveLength(3);
    expect(design.getState().history[1]?.label).toBe("undid moved node");
    expect(design.getState().design.layout?.api).toEqual({ x: 20, y: 0 });
  });
});

/**
 * A design with a persisted log opens holding a WINDOW of it, not the whole
 * thing — the store copies `history` on every dispatch, so seeding ten thousand
 * entries would put that copy in the path of every keystroke
 * (`docs/MILESTONE-16.md`). The cost is that `history[0]` is no longer position
 * 1, and everything that turned an index into a position has to know.
 */
describe("a seeded window", () => {
  const seeded = (from: number, count: number) => {
    const opened = chain();
    const entries: HistoryEntry[] = Array.from({ length: count }, (_, index) => ({
      logPosition: from + index,
      createdAt: "2026-01-01T00:00:00.000Z",
      command: scale(index + 2),
      label: `scaled to ${(index + 2).toString()}`,
    }));

    return createDesignStore(
      applyCommands(
        opened,
        entries.map((e) => e.command),
      ).design,
      createDefaultWorkload("client"),
      {
        now: () => "2026-01-01T00:00:00.000Z",
        seed: { base: opened, basePosition: from - 1, history: entries },
      },
    );
  };

  it("opens with the window already persisted, and nothing to undo", () => {
    const design = seeded(801, 3);
    const state = design.getState();

    expect(state.basePosition).toBe(800);
    expect(state.history).toHaveLength(3);
    expect(state.persistedThrough).toBe(803);
    expect(pendingHistory(state)).toEqual([]);
    // The record survives a reload; taking back your own edits does not.
    expect(canUndo(state)).toBe(false);
  });

  it("numbers a new entry from the window's tip, not from its length", () => {
    const design = seeded(801, 3);
    design.getState().dispatch(scale(42), "scaled to 42");

    expect(design.getState().history.at(-1)?.logPosition).toBe(804);
  });

  it("reconstructs points inside the window, and clamps below it", () => {
    const design = seeded(801, 3);
    const state = design.getState();

    expect(designAt(state, 800).nodes[1]?.replicas).toBe(1);
    expect(designAt(state, 801).nodes[1]?.replicas).toBe(2);
    expect(designAt(state, 803).nodes[1]?.replicas).toBe(4);
    // Position 700 is outside what this store holds. `base` rather than a
    // wrong answer — callers generate positions from `basePosition` up.
    expect(designAt(state, 700)).toEqual(state.base);
  });

  /**
   * The recovery of last resort: a resume gap wider than the replay buffer, or
   * a save refused as stale. It is `createDesignStore`'s seeding, re-run on a
   * live store, so it has to land in the same state a fresh one would.
   */
  describe("reseeding from the server", () => {
    const reseededTo = (from: number, count: number) => {
      const design = seeded(801, 3);
      const opened = chain();
      const entries: HistoryEntry[] = Array.from({ length: count }, (_, index) => ({
        logPosition: from + index,
        createdAt: "2026-01-01T00:00:00.000Z",
        command: scale(index + 2),
        label: `scaled to ${(index + 2).toString()}`,
      }));
      const current = applyCommands(
        opened,
        entries.map((each) => each.command),
      ).design;

      design.getState().reseed(current, createDefaultWorkload("client"), {
        base: opened,
        basePosition: from - 1,
        history: entries,
      });
      return design;
    };

    it("lands where a store constructed with the same seed would", () => {
      const state = reseededTo(900, 2).getState();
      const fresh = seeded(900, 2).getState();

      expect(state.basePosition).toBe(fresh.basePosition);
      expect(state.persistedThrough).toBe(fresh.persistedThrough);
      expect(state.base).toEqual(fresh.base);
      expect(state.history).toEqual(fresh.history);
      expect(state.design).toEqual(fresh.design);
    });

    /**
     * The bug this had while it sat uncalled: it set `base` to the INCOMING
     * design rather than the seed's. `basePosition` is the position OF `base`,
     * so the pair disagreed and every reconstructed point but the tip came back
     * wrong — silently, since `designAt` cannot tell.
     */
    it("replays inside the new window from the right end", () => {
      const state = reseededTo(900, 2).getState();

      expect(designAt(state, 899).nodes[1]?.replicas).toBe(1);
      expect(designAt(state, 900).nodes[1]?.replicas).toBe(2);
      expect(designAt(state, 901).nodes[1]?.replicas).toBe(3);
    });

    /** The stacks point at positions this log does not have. */
    it("drops everything provisional", () => {
      const design = seeded(801, 3);
      design.getState().dispatch(scale(9), "scaled to 9");
      expect(canUndo(design.getState())).toBe(true);

      design.getState().reseed(chain(), createDefaultWorkload("client"), {
        base: chain(),
        basePosition: 900,
        history: [],
      });

      const state = design.getState();
      expect(canUndo(state)).toBe(false);
      expect(state.pendingRemote).toEqual([]);
      expect(pendingHistory(state)).toEqual([]);
      expect(state.persistedThrough).toBe(900);
    });

    /** A document with no log at all still has to be adoptable. */
    it("takes a document whose log starts here", () => {
      const design = seeded(801, 3);

      design.getState().reseed(chain(), createDefaultWorkload("client"));

      const state = design.getState();
      expect(state.basePosition).toBe(0);
      expect(state.history).toEqual([]);
      expect(state.base).toEqual(state.design);
    });

    /** The row brings the whole document, and the workload is part of it. */
    it("adopts the workload that came with it", () => {
      const design = seeded(801, 3);

      design.getState().reseed(chain(), { ...createDefaultWorkload("client"), rps: 9999 });

      expect(design.getState().workload.rps).toBe(9999);
    });
  });

  it("undoes an entry it was seeded with, not just one it made", () => {
    const design = seeded(801, 3);
    design.getState().dispatch(scale(42), "scaled to 42");

    design.getState().undo();

    expect(design.getState().design.nodes[1]?.replicas).toBe(4);
    expect(design.getState().history.at(-1)?.undoesLogPosition).toBe(804);
  });

  it("sends only what the server has not got", () => {
    const design = seeded(801, 2);
    design.getState().dispatch(scale(9), "scaled to 9");
    design.getState().dispatch(scale(10), "scaled to 10");

    expect(pendingHistory(design.getState()).map((entry) => entry.logPosition)).toEqual([803, 804]);

    design.getState().markPersisted([{ logPosition: 803, createdAt: "2026-08-12T00:00:00.000Z" }]);
    expect(pendingHistory(design.getState()).map((entry) => entry.logPosition)).toEqual([804]);
  });

  /**
   * A save that lands out of order must not walk the mark backwards and
   * re-send entries the server already holds.
   */
  it("never moves the persisted mark backwards", () => {
    const design = seeded(801, 2);
    design.getState().dispatch(scale(9), "scaled to 9");

    design.getState().markPersisted([{ logPosition: 803, createdAt: "2026-08-12T00:00:00.000Z" }]);
    design.getState().markPersisted([{ logPosition: 801, createdAt: "2026-08-12T00:00:00.000Z" }]);

    expect(design.getState().persistedThrough).toBe(803);
  });
});

describe("load", () => {
  it("re-points a workload whose source is not in the incoming design", () => {
    // Found in the browser: the store is built with a workload aimed at the
    // seed design's node, then a restored draft replaces the design underneath
    // it. The dangling source injected no traffic at all, which reads as a
    // broken solver rather than a broken reference.
    const design = store();
    const other: Design = {
      schema: "sdc/design@1",
      id: "design-2",
      title: "Other",
      nodes: [{ id: "elsewhere", component: "traffic.client", replicas: 1 }],
      edges: [],
    };

    design.getState().load(other);

    expect(design.getState().workload.segments[0]?.source).toBe("elsewhere");
  });

  it("leaves a workload alone when its source still resolves", () => {
    const design = store();
    const before = design.getState().workload;

    design.getState().load(chain());

    expect(design.getState().workload).toBe(before);
  });

  it("takes an incoming workload over the one already here", () => {
    const design = store();

    design.getState().load(chain(), { rps: 7500, segments: [] });

    expect(design.getState().workload.rps).toBe(7500);
  });

  it("re-points an INCOMING workload too, not just the resident one", () => {
    // An incoming workload used to be taken verbatim, which was safe only
    // while no storage path carried one. Both do now, so a design saved
    // before a node was deleted arrives naming it — and a dangling source
    // injects no traffic, the same silent failure the resident case fixes.
    const design = store();

    design.getState().load(chain(), {
      rps: 2000,
      segments: [{ id: "default", label: "User traffic", source: "deleted", rate: { share: 1 } }],
    });

    expect(design.getState().workload.segments[0]?.source).toBe(chain().nodes[0]?.id);
  });
});

describe("designAt", () => {
  /**
   * Undo was its only caller since Phase 1, so what it does at an arbitrary
   * point was implied by one walk backwards and never asserted. The history
   * rail reads it at every point at once, and undo now reads exactly one — the
   * position before whatever it is reversing.
   */
  it("reconstructs the design at any point in the log", () => {
    const design = store();
    [2, 5, 9].forEach((replicas, index) => {
      design.getState().dispatch(scale(replicas), `scaled to ${replicas.toString()}`, {
        // Distinct keys, or the three fold into one entry.
        coalesceKey: `step-${index.toString()}`,
      });
    });

    const state = design.getState();

    // `0` is the design before any command — the one position no entry holds.
    expect(designAt(state, 0).nodes[1]?.replicas).toBe(1);
    expect(designAt(state, 1).nodes[1]?.replicas).toBe(2);
    expect(designAt(state, 2).nodes[1]?.replicas).toBe(5);
    expect(designAt(state, 3).nodes[1]?.replicas).toBe(9);
  });

  it("agrees with the live design at the tip", () => {
    const design = store();
    design.getState().dispatch(scale(7), "scaled");

    const state = design.getState();

    // The property the rail depends on: replaying the whole log and holding the
    // design are the same answer, or "now" would render differently from the
    // last entry beside it. It has to survive an undo too, since an undo now
    // extends the log rather than stepping back over it.
    expect(canonicalDesignForm(designAt(state, state.history.length))).toBe(
      canonicalDesignForm(state.design),
    );

    design.getState().undo();
    const undone = design.getState();

    expect(canonicalDesignForm(designAt(undone, undone.history.length))).toBe(
      canonicalDesignForm(undone.design),
    );
  });

  it("replays from the nearest snapshot rather than from the base", () => {
    // Snapshots land every 50 entries and exist to bound replay. Crossing one
    // is the case where an off-by-one in which side `snapshot` falls on would
    // show up — every design after it would be one command behind.
    const design = store();
    Array.from({ length: 60 }, (_, index) => index).forEach((index) => {
      design
        .getState()
        .dispatch(scale(index + 1), "scaled", { coalesceKey: `s${index.toString()}` });
    });

    const state = design.getState();
    const snapshotPosition = state.history.find(
      (entry) => entry.snapshot !== undefined,
    )?.logPosition;

    expect(snapshotPosition).toBe(50);
    expect(designAt(state, 50).nodes[1]?.replicas).toBe(50);
    expect(designAt(state, 51).nodes[1]?.replicas).toBe(51);
  });
});

describe("undo", () => {
  it("puts the design back exactly", () => {
    const design = store();
    const before = canonicalDesignForm(design.getState().design);

    design.getState().dispatch(scale(9), "scaled api");
    design.getState().undo();

    expect(canonicalDesignForm(design.getState().design)).toBe(before);
  });

  it("restores what a cascading delete took with it", () => {
    // The case an inverse-op undo has to carry state for: removing a node
    // deletes its edges, and replay brings them back without the command
    // having recorded them.
    const design = store();
    const before = canonicalDesignForm(design.getState().design);

    design.getState().dispatch({ op: "removeNode", nodeId: "api" }, "removed api");
    expect(design.getState().design.edges).toEqual([]);

    design.getState().undo();

    expect(canonicalDesignForm(design.getState().design)).toBe(before);
  });

  it("walks back through several commands one at a time", () => {
    const design = store();
    [1, 2, 3].forEach((replicas) => design.getState().dispatch(scale(replicas), `scaled`));

    design.getState().undo();
    expect(design.getState().design.nodes.find((each) => each.id === "api")?.replicas).toBe(2);

    design.getState().undo();
    expect(design.getState().design.nodes.find((each) => each.id === "api")?.replicas).toBe(1);
  });

  /**
   * Invariant 3 after an undo, through the whole path rather than at
   * `applyCommand` alone: the key was never there, so putting it back means
   * removing it — and `params` goes with it rather than being left `{}`.
   *
   * This is the one the twelfth command exists for. Without `unsetParam` the
   * only expressible inverse writes the resolved default into the design, which
   * is the sparseness violation the phase set out to make impossible.
   */
  it("removes a param key it had to invent, rather than writing the default back", () => {
    const design = normalisingStore();
    design.getState().dispatch(setParam("concurrency", 256), "set concurrency");

    design.getState().undo();

    expect(paramsOf(design)).toBeUndefined();
    expect(design.getState().history.at(-1)?.command).toEqual({
      op: "unsetParam",
      nodeId: "api",
      key: "concurrency",
    });
  });

  it("does nothing at the start of history", () => {
    const design = store();
    const before = canonicalDesignForm(design.getState().design);

    design.getState().undo();
    design.getState().undo();

    expect(canonicalDesignForm(design.getState().design)).toBe(before);
    expect(design.getState().history).toEqual([]);
    expect(canUndo(design.getState())).toBe(false);
  });
});

describe("redo", () => {
  it("returns the design it undid", () => {
    const design = store();
    design.getState().dispatch(scale(7), "scaled api");
    const after = canonicalDesignForm(design.getState().design);

    design.getState().undo();
    design.getState().redo();

    expect(canonicalDesignForm(design.getState().design)).toBe(after);
    expect(canRedo(design.getState())).toBe(false);
  });

  it("does nothing with nothing undone", () => {
    const design = store();
    design.getState().dispatch(scale(7), "scaled api");
    design.getState().redo();

    expect(design.getState().history).toHaveLength(1);
    expect(design.getState().design.nodes.find((each) => each.id === "api")?.replicas).toBe(7);
  });

  it("walks forward through several undos in the order they were made", () => {
    const design = store();
    design.getState().dispatch(scale(2), "scaled to 2");
    design.getState().dispatch(scale(3), "scaled to 3");

    design.getState().undo();
    design.getState().undo();
    expect(design.getState().design.nodes.find((each) => each.id === "api")?.replicas).toBe(1);

    design.getState().redo();
    expect(design.getState().design.nodes.find((each) => each.id === "api")?.replicas).toBe(2);

    design.getState().redo();
    expect(design.getState().design.nodes.find((each) => each.id === "api")?.replicas).toBe(3);
    expect(canRedo(design.getState())).toBe(false);
  });

  /**
   * The case the old cursor could not express and the reason a redo reverses
   * the UNDO entry rather than re-applying the original command: after a redo,
   * the thing on top of the undo stack is the redo entry itself, so undo needs
   * no special case for it.
   */
  it("leaves undo working afterwards", () => {
    const design = store();
    design.getState().dispatch(scale(7), "scaled api");
    const opened = canonicalDesignForm(designAt(design.getState(), 0));

    design.getState().undo();
    design.getState().redo();
    expect(canUndo(design.getState())).toBe(true);

    design.getState().undo();

    expect(canonicalDesignForm(design.getState().design)).toBe(opened);
  });

  it("is discarded by an edit made after an undo", () => {
    const design = store();
    design.getState().dispatch(scale(2), "scaled to 2");
    design.getState().dispatch(scale(3), "scaled to 3");
    design.getState().undo();
    design.getState().dispatch(scale(8), "scaled to 8");

    expect(canRedo(design.getState())).toBe(false);
  });
});

/**
 * The reason this phase exists. `dispatch` used to do
 * `history.slice(0, cursor + 1)`, which is correct with one editor and a
 * data-loss bug with two: undo then type, and everything the other person did
 * in between is gone from the log rather than merely off screen
 * (`docs/MILESTONE-15.md`).
 */
describe("the log is append-only", () => {
  it("keeps every entry when an edit follows an undo", () => {
    const design = store();
    design.getState().dispatch(scale(2), "scaled to 2");
    design.getState().dispatch(scale(3), "scaled to 3");
    design.getState().undo();
    design.getState().dispatch(scale(8), "scaled to 8");

    expect(design.getState().history.map((entry) => entry.label)).toEqual([
      "scaled to 2",
      "scaled to 3",
      "undid scaled to 3",
      "scaled to 8",
    ]);
  });

  it("never reuses a position, so an entry is identified by one for good", () => {
    const design = store();
    design.getState().dispatch(scale(2), "scaled to 2");
    design.getState().undo();
    design.getState().dispatch(scale(8), "scaled to 8");
    design.getState().undo();
    design.getState().redo();

    expect(design.getState().history.map((entry) => entry.logPosition)).toEqual([1, 2, 3, 4, 5]);
  });

  it("names what it reversed, and a redo names the undo rather than the edit", () => {
    const design = store();
    design.getState().dispatch(scale(2), "scaled to 2");
    design.getState().undo();
    design.getState().redo();

    expect(
      design.getState().history.map((entry) => [entry.label, entry.undoesLogPosition]),
    ).toEqual([
      ["scaled to 2", undefined],
      ["undid scaled to 2", 1],
      // 2, not 1 — every entry is named by at most one later entry, which is
      // what keeps `undoesLogPosition` a chain rather than a set.
      ["redid scaled to 2", 2],
    ]);
  });

  it("carries the original edit's label however many times it is reversed", () => {
    const design = store();
    design.getState().dispatch(scale(2), "scaled to 2");
    [0, 1, 2].forEach(() => {
      design.getState().undo();
      design.getState().redo();
    });

    expect(design.getState().history.at(-1)?.label).toBe("redid scaled to 2");
  });

  /**
   * The one that would catch a wrong stack. Each press is asserted against what
   * a cursor over a truncating log would have shown, so "behaves exactly as it
   * does today from a user's seat" is pinned rather than argued — and the tail
   * of it is the sequence the old code got right only by discarding entries.
   */
  it("lands where a cursor would have, through edits and reversals interleaved", () => {
    const design = store();
    const replicas = () =>
      design.getState().design.nodes.find((each) => each.id === "api")?.replicas;

    design.getState().dispatch(scale(2), "scaled to 2");
    design.getState().dispatch(scale(3), "scaled to 3");
    design.getState().dispatch(scale(4), "scaled to 4");
    expect(replicas()).toBe(4);

    design.getState().undo();
    expect(replicas()).toBe(3);
    design.getState().undo();
    expect(replicas()).toBe(2);

    design.getState().redo();
    expect(replicas()).toBe(3);

    // An edit here buries the redo of "scaled to 4" without deleting it.
    design.getState().dispatch(scale(9), "scaled to 9");
    expect(canRedo(design.getState())).toBe(false);

    design.getState().undo();
    expect(replicas()).toBe(3);
    design.getState().undo();
    expect(replicas()).toBe(2);
    design.getState().undo();
    expect(replicas()).toBe(1);
    expect(canUndo(design.getState())).toBe(false);

    design.getState().redo();
    expect(replicas()).toBe(2);
  });

  /**
   * An undo is an ordinary entry carrying an ordinary command, which is the
   * whole point: `designAt` replays it like any other, so the timeline can show
   * the design at a point that only exists because someone pressed undo.
   */
  it("replays through an undo entry like any other", () => {
    const design = store();
    design.getState().dispatch(scale(2), "scaled to 2");
    design.getState().dispatch(scale(3), "scaled to 3");
    design.getState().undo();

    const state = design.getState();

    expect(designAt(state, 2).nodes[1]?.replicas).toBe(3);
    expect(designAt(state, 3).nodes[1]?.replicas).toBe(2);
  });
});

describe("snapshots", () => {
  const longSession = () => {
    const design = store();
    Array.from({ length: 120 }, (_, index) =>
      design.getState().dispatch(scale(index + 1), `scaled to ${index + 1}`),
    );
    return design;
  };

  it("lands every fiftieth entry, so replay does not restart from the base", () => {
    const withSnapshot = longSession()
      .getState()
      .history.filter((entry) => entry.snapshot !== undefined)
      .map((entry) => entry.logPosition);

    expect(withSnapshot).toEqual([50, 100]);
  });

  it("replays correctly across one", () => {
    // The off-by-one this design invites: `snapshot` holds the design AFTER its
    // own command, so replay must apply everything strictly after it. Read the
    // other way, every design past entry 50 comes back one command stale.
    const design = longSession();
    design.getState().undo();

    expect(design.getState().design.nodes.find((each) => each.id === "api")?.replicas).toBe(119);
  });

  it("replays correctly back to before the first one", () => {
    const design = longSession();
    Array.from({ length: 100 }, () => design.getState().undo());

    expect(design.getState().design.nodes.find((each) => each.id === "api")?.replicas).toBe(20);
  });
});

describe("the dirty set", () => {
  it("accumulates until it is taken", () => {
    const design = store();
    design.getState().dispatch(scale(2), "scaled api");
    design.getState().dispatch({ op: "addNode", node: node("cache") }, "added cache");

    expect([...design.getState().dirty.nodes].sort()).toEqual(["api", "cache"]);
  });

  it("empties when taken, so the next frame starts clean", () => {
    const design = store();
    design.getState().dispatch(scale(2), "scaled api");

    expect([...design.getState().takeDirty().nodes]).toEqual(["api"]);
    expect([...design.getState().dirty.nodes]).toEqual([]);
  });

  it("marks what an undo brings back, not just what it removes", () => {
    const design = store();
    design.getState().dispatch({ op: "removeNode", nodeId: "api" }, "removed api");
    design.getState().takeDirty();

    design.getState().undo();

    const dirty = design.getState().takeDirty();
    expect([...dirty.nodes].sort()).toEqual(["api", "client"]);
    expect([...dirty.edges]).toEqual(["client-api"]);
  });
});

describe("load", () => {
  const other = (): Design => ({
    schema: "sdc/design@1",
    id: "design-2",
    title: "Other",
    nodes: [node("worker")],
    edges: [],
  });

  it("drops a history that would no longer apply", () => {
    const design = store();
    design.getState().dispatch(scale(3), "scaled api");
    design.getState().load(other());

    expect(design.getState().history).toEqual([]);
    expect(canUndo(design.getState())).toBe(false);
    expect(canRedo(design.getState())).toBe(false);
  });

  it("dirties the outgoing design as well as the incoming one", () => {
    const design = store();
    design.getState().takeDirty();
    design.getState().load(other());

    expect([...design.getState().dirty.nodes].sort()).toEqual(["api", "client", "worker"]);
  });
});

describe("readOnly", () => {
  const readOnlyStore = (design: Design = chain()) =>
    createDesignStore(design, createDefaultWorkload("client"), {
      now: () => "2026-01-01T00:00:00.000Z",
      readOnly: true,
    });

  it("ignores a dispatch instead of applying it", () => {
    const design = readOnlyStore();
    design.getState().dispatch(scale(4), "scaled api to 4");

    expect(design.getState().design.nodes.find((each) => each.id === "api")?.replicas).toBe(1);
    expect(design.getState().history).toEqual([]);
  });

  it("leaves undo and redo as no-ops", () => {
    // A read-only store can never actually accumulate history — `dispatch`
    // above is what would, and it's already blocked — so this exercises the
    // guard's safety (no throw, no state change) rather than a scenario the
    // app itself can reach.
    const design = readOnlyStore();

    design.getState().undo();
    design.getState().redo();

    expect(design.getState().history).toEqual([]);
  });

  it("ignores setWorkload", () => {
    const design = readOnlyStore();
    const before = design.getState().workload;

    design.getState().setWorkload(createDefaultWorkload("api"));

    expect(design.getState().workload).toBe(before);
  });

  it("still allows load, since that is how the document is seeded at all", () => {
    const design = readOnlyStore();
    const replacement: Design = { ...chain(), title: "Replacement" };

    design.getState().load(replacement);

    expect(design.getState().design.title).toBe("Replacement");
  });

  it("starts with no rejection to report", () => {
    expect(readOnlyStore().getState().rejection).toBeNull();
  });

  it("records a rejection with the label of what was attempted, and why", () => {
    const design = readOnlyStore();

    design.getState().dispatch(scale(4), "scaled api to 4");

    expect(design.getState().rejection).toEqual({
      label: "scaled api to 4",
      reason: "read-only",
      holderConnectionId: null,
      occurrence: 1,
    });
  });

  it("bumps occurrence on every rejection, even a repeat of the same label", () => {
    const design = readOnlyStore();

    design.getState().undo();
    design.getState().undo();
    design.getState().redo();

    expect(design.getState().rejection?.occurrence).toBe(3);
    expect(design.getState().rejection?.label).toBe("redo");
  });
});

/**
 * Somebody else's command, arriving over the relay (`docs/MILESTONE-17.md`).
 *
 * Two arms since step 2.5. A live relay carries no position — Postgres has not
 * seen it — so it is applied and held; the position arrives separately once its
 * writer's save lands. What is pinned here is what neither arm may do: put a
 * stranger's edit on your undo stack, or leave it looking like an unsaved local
 * one your autosave would send back as your own work.
 */
const persisted = (ref: string, logPosition: number, command = scale(7), label = "theirs") => ({
  ref,
  command,
  label,
  logPosition,
  createdAt: "2026-08-12T00:00:00.000Z",
});

/**
 * The refs that tie a local edit to the position its save assigns.
 *
 * Minted per LOG ENTRY rather than per dispatch, which is what lets a drag —
 * forty dispatches folded into one entry — reach the room as one edit.
 */
describe("what this client offers the room", () => {
  const refStore = () => {
    const minted = { count: 0 };
    return createDesignStore(chain(), createDefaultWorkload("client"), {
      now: () => "2026-01-01T00:00:00.000Z",
      newRef: () => `ref-${(minted.count += 1).toString()}`,
    });
  };

  /** Every claim answered, which is the steady state and most of these cases. */
  const SETTLED: ReadonlySet<string> = new Set();
  const offered = (design: ReturnType<typeof refStore>, waitingOn = SETTLED) =>
    pendingRelay(design.getState(), waitingOn);

  it("offers every unsaved edit, with a ref each", () => {
    const design = refStore();
    design.getState().dispatch(scale(2), "scaled");
    design.getState().dispatch(scaleClient(3), "scaled the client");

    expect(offered(design).map((each) => each.ref)).toEqual(["ref-1", "ref-2"]);
  });

  it("keeps one ref across a coalescing gesture", () => {
    const design = refStore();
    const coalesceKey = "one-drag";
    design.getState().dispatch(scale(2), "scaled", { coalesceKey });
    design.getState().dispatch(scale(3), "scaled", { coalesceKey });
    design.getState().dispatch(scale(4), "scaled", { coalesceKey });

    const pending = offered(design);
    expect(pending).toHaveLength(1);
    expect(pending[0]?.ref).toBe("ref-1");
  });

  /**
   * An undo is an ordinary command with an inverse in it (Phase 15), so it has
   * to travel like one. It did not: `reverseTopOf` never minted a ref, and both
   * `pendingRelay` and `persistedPatch` find an entry BY its ref — so an undo
   * was applied locally, written to Postgres, and reached nobody. The other
   * board went on showing the state that had just been taken back until
   * somebody reloaded. Found by the two-session run, not by any of these.
   */
  it("offers an undo, which is an edit like any other", () => {
    const design = refStore();
    design.getState().dispatch(scale(2), "scaled");
    design.getState().markPersisted([{ logPosition: 1, createdAt: "2026-08-12T00:00:00.000Z" }]);

    design.getState().undo();

    const pending = offered(design);
    expect(pending).toHaveLength(1);
    expect(pending[0]?.label).toBe("undid scaled");
  });

  it("offers a redo too, for the same reason", () => {
    const design = refStore();
    design.getState().dispatch(scale(2), "scaled");
    design.getState().undo();
    design.getState().markPersisted([
      { logPosition: 1, createdAt: "2026-08-12T00:00:00.000Z" },
      { logPosition: 2, createdAt: "2026-08-12T00:00:00.000Z" },
    ]);

    design.getState().redo();

    expect(offered(design).map((each) => each.label)).toEqual(["redid scaled"]);
  });

  /** A position with no ref is a position `lastPersisted` cannot report. */
  it("reports an undo's position to the room once its save lands", () => {
    const design = refStore();
    design.getState().dispatch(scale(2), "scaled");
    design.getState().undo();

    design.getState().markPersisted([
      { logPosition: 1, createdAt: "2026-08-12T00:00:00.000Z" },
      { logPosition: 2, createdAt: "2026-08-12T00:00:00.000Z" },
    ]);

    expect(design.getState().lastPersisted.map((each) => each.logPosition)).toEqual([1, 2]);
  });

  /**
   * The other half of `rollbackDenied`, and the half that was missing.
   *
   * A claim is made on selecting and its answer is a round trip away, so a drag
   * that starts on the same click dispatches inside that window. The relay's
   * leading edge sent the first frame at once; the denial then took it back on
   * this client and nowhere else, leaving every other board with a move no save
   * would ever confirm. Silent, and only ever visible to the OTHER person.
   */
  it("withholds an edit whose claim has not been answered", () => {
    const design = refStore();
    design.getState().dispatch(scale(2), "scaled");

    expect(offered(design, new Set(["api"]))).toEqual([]);
  });

  it("offers it the moment the claim is answered", () => {
    const design = refStore();
    design.getState().dispatch(scale(2), "scaled");
    expect(offered(design, new Set(["api"]))).toEqual([]);

    expect(offered(design).map((each) => each.ref)).toEqual(["ref-1"]);
  });

  /** One unanswered member holds the whole gesture, because a batch is one edit. */
  it("withholds a multi-node drag when one member's claim is unanswered", () => {
    const design = refStore();
    design.getState().dispatch(
      {
        op: "batch",
        label: "moved nodes",
        commands: [
          { op: "move", nodeId: "client", to: { x: 10, y: 0 } },
          { op: "move", nodeId: "api", to: { x: 20, y: 0 } },
        ],
      },
      "moved nodes",
    );

    expect(offered(design, new Set(["api"]))).toEqual([]);
  });

  /**
   * A command that claims nothing is never gated, or an edge edit made while a
   * node's claim was in flight would sit on this client forever.
   */
  it("offers an edge edit while a node's claim is still in flight", () => {
    const design = refStore();
    design
      .getState()
      .dispatch({ op: "patchEdge", edgeId: "client-api", patch: { mode: "async" } }, "made async");

    expect(offered(design, new Set(["api"])).map((each) => each.label)).toEqual(["made async"]);
  });

  it("stops offering an edit once its save reports back", () => {
    const design = refStore();
    design.getState().dispatch(scale(2), "scaled");

    design.getState().markPersisted([{ logPosition: 1, createdAt: "2026-08-12T00:00:00.000Z" }]);

    expect(offered(design)).toEqual([]);
    // And hands the relay what to report, with Postgres's timestamp.
    expect(design.getState().lastPersisted).toEqual([
      {
        ref: "ref-1",
        command: scale(2),
        label: "scaled",
        logPosition: 1,
        createdAt: "2026-08-12T00:00:00.000Z",
      },
    ]);
  });

  /** The renumbering has to carry the refs, or a save reports the wrong edit. */
  it("keeps a ref pointing at its entry after somebody else's lands first", () => {
    const design = refStore();
    design.getState().dispatch(scale(2), "mine");

    design.getState().confirmRemote([
      {
        ref: "theirs",
        command: scaleClient(9),
        label: "theirs",
        logPosition: 1,
        createdAt: "2026-08-12T00:00:00.000Z",
      },
    ]);
    design.getState().markPersisted([{ logPosition: 2, createdAt: "2026-08-12T00:00:01.000Z" }]);

    expect(design.getState().lastPersisted).toEqual([
      {
        ref: "ref-1",
        command: scale(2),
        label: "mine",
        logPosition: 2,
        createdAt: "2026-08-12T00:00:01.000Z",
      },
    ]);
  });
});

/**
 * One editor per node (`docs/MILESTONE-17.md` step 5).
 *
 * Refused through the same path a read-only design uses, which is the whole
 * point of the gate's decision: a lock is that refusal with a narrower scope,
 * so there is one mechanism to render rather than two.
 */
describe("a node somebody else is editing", () => {
  const held = (design: ReturnType<typeof store>, by = "them") => {
    design.getState().setLocks(new Map([["api", by]]), "me");
    return design;
  };

  it("refuses an edit and leaves the document alone", () => {
    const design = held(store());

    design.getState().dispatch(scale(7), "scaled");

    expect(design.getState().design.nodes[1]?.replicas).toBe(1);
    expect(design.getState().history).toEqual([]);
    expect(design.getState().rejection).toMatchObject({
      label: "scaled",
      reason: "held-by-another",
      holderConnectionId: "them",
    });
  });

  it("lets you edit a different node", () => {
    const design = held(store());

    design.getState().dispatch(scaleClient(3), "scaled the client");

    expect(design.getState().design.nodes[0]?.replicas).toBe(3);
  });

  /** Your own lock is not a refusal — a second edit of a node you hold must work. */
  it("does not refuse a node you hold yourself", () => {
    const design = held(store(), "me");

    design.getState().dispatch(scale(7), "scaled");

    expect(design.getState().design.nodes[1]?.replicas).toBe(7);
  });

  /**
   * A batch claims every node its children do, so one held member refuses the
   * whole gesture — which is what a multi-node drag is.
   */
  it("refuses a batch that touches a held node", () => {
    const design = held(store());

    design
      .getState()
      .dispatch(
        { op: "batch", label: "moved nodes", commands: [scaleClient(4), scale(4)] },
        "moved nodes",
      );

    expect(design.getState().design.nodes[0]?.replicas).toBe(1);
    expect(design.getState().history).toEqual([]);
  });

  /**
   * The document does not ask for a lock at all any more — selecting a node is
   * what claims it, and that lives in the interaction store
   * (`docs/MILESTONE-17.md`, step 5). What is left here is enforcement.
   */
  it("asks for nothing when it edits, since a claim is not the document's to make", () => {
    const design = store();

    design.getState().dispatch(scale(2), "scaled");

    expect(design.getState().locks.size).toBe(0);
  });

  /**
   * The rollback the gate settled: by inverse, not by snapshot, which works only
   * because Phase 15 made every command invertible. Nothing was relayed — the
   * seam asks before it relays — so nobody else saw the edit being taken back.
   */
  it("takes back an edit the room refused", () => {
    const design = store();
    design.getState().dispatch(scale(7), "scaled");
    expect(design.getState().design.nodes[1]?.replicas).toBe(7);

    design.getState().rollbackDenied("api");

    expect(design.getState().design.nodes[1]?.replicas).toBe(1);
    expect(design.getState().history).toEqual([]);
    expect(design.getState().undoable).toEqual([]);
  });

  it("leaves edits to other nodes standing when one is refused", () => {
    const design = store();
    design.getState().dispatch(scaleClient(3), "scaled the client");
    design.getState().dispatch(scale(7), "scaled the api");

    design.getState().rollbackDenied("api");

    expect(design.getState().design.nodes[0]?.replicas).toBe(3);
    expect(design.getState().design.nodes[1]?.replicas).toBe(1);
    expect(design.getState().history.map((each) => each.label)).toEqual(["scaled the client"]);
  });

  /**
   * Removing from the middle would leave a hole in a log that has to stay dense
   * for `designAt` to slice it, so a denial that is not the tail is refused out
   * loud rather than half-applied.
   */
  it("refuses to take back an edit that is not the tail", () => {
    const design = store();
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    design.getState().dispatch(scale(7), "scaled the api");
    design.getState().dispatch(scaleClient(3), "scaled the client");

    design.getState().rollbackDenied("api");

    expect(design.getState().design.nodes[1]?.replicas).toBe(7);
    expect(design.getState().history).toHaveLength(2);
    expect(warned).toHaveBeenCalledOnce();
    warned.mockRestore();
  });

  /**
   * The combination two live sessions broke, which neither half's own tests
   * reach: confirm somebody else's edit, THEN take back your own.
   *
   * `confirmedPatch` renumbers local work up to make room, and `rollbackPatch`
   * reverses the trailing run of it. Each is tested alone and each passes; what
   * has to hold is that after the renumbering, this client's own unsaved entry
   * is still above `persistedThrough` and still reachable by the rollback.
   */
  it("still takes back its own edit after somebody else's lands first", () => {
    const design = store();
    design.getState().dispatch(scale(7), "mine");

    design.getState().confirmRemote([
      {
        ref: "theirs",
        command: scaleClient(9),
        label: "theirs",
        logPosition: 1,
        createdAt: "2026-08-12T00:00:00.000Z",
      },
    ]);
    // Mine moved up behind theirs, and is still unsaved.
    expect(pendingHistory(design.getState()).map((each) => each.label)).toEqual(["mine"]);

    design.getState().rollbackDenied("api");

    expect(design.getState().design.nodes[1]?.replicas).toBe(1);
    expect(design.getState().history.map((each) => each.label)).toEqual(["theirs"]);
    // And theirs is untouched.
    expect(design.getState().design.nodes[0]?.replicas).toBe(9);
  });

  /**
   * A drag, in the shape `dragNodes` produces it: one `batch` of ABSOLUTE
   * `move`s per frame, every frame folded into a single entry by a shared
   * `coalesceKey`.
   */
  const dragTo = (
    design: ReturnType<typeof store>,
    positions: Record<string, { x: number; y: number }>,
  ) => {
    const label = Object.keys(positions).length > 1 ? "moved nodes" : "moved node";
    const commands: Command[] = Object.entries(positions).map(([nodeId, to]) => ({
      op: "move",
      nodeId,
      to,
    }));
    design.getState().dispatch({ op: "batch", label, commands }, label, {
      coalesceKey: "one-drag",
    });
  };

  const placed = (): Design => ({
    ...chain(),
    layout: { api: { x: 100, y: 100 }, client: { x: 0, y: 0 } },
  });

  /**
   * The gate's own wording — an optimistic apply taken back by inverse — in the
   * only shape that reaches it in practice.
   *
   * A denial lands within a Redis round trip of the first frame, so what is
   * pending is one FOLDED entry rather than a run of them, and folding replaces
   * the entry rather than appending to it: the log holds the drag's last frame
   * and none of the ones before it. The reversal has to land where the drag
   * STARTED, which it does only because the inverse is computed against
   * `designAt(logPosition - 1)` — the document before the whole gesture — and
   * not against the frame before its end.
   *
   * Written after an hour in two browser tabs could not settle it either way:
   * the denial races an autosave there, while this is the same arithmetic with
   * the race taken out.
   */
  it("takes back a whole coalesced drag, not just its last frame", () => {
    const design = store(placed());

    dragTo(design, { api: { x: 140, y: 100 } });
    dragTo(design, { api: { x: 180, y: 100 } });
    dragTo(design, { api: { x: 220, y: 100 } });
    // One entry, not three. The fold is half of what is under test.
    expect(design.getState().history).toHaveLength(1);

    design.getState().rollbackDenied("api");

    expect(design.getState().design.layout?.api).toEqual({ x: 100, y: 100 });
    expect(design.getState().history).toEqual([]);
    expect(design.getState().undoable).toEqual([]);
  });

  /**
   * The same drag on a node the layout never pinned, where `move`'s inverse is
   * `unsetLayout` rather than another `move`. Putting it back means leaving it
   * to be laid out again, not pinning it where the auto-layout happened to
   * place it.
   */
  it("takes back a drag of a node that had no hint, leaving it unplaced", () => {
    const design = store();

    dragTo(design, { api: { x: 40, y: 40 } });
    dragTo(design, { api: { x: 80, y: 40 } });

    design.getState().rollbackDenied("api");

    expect(design.getState().design.layout?.api).toBeUndefined();
  });

  /**
   * One refused member takes the whole gesture back, because a multi-node drag
   * is one edit and `claimedNodesOf` reads a batch as claiming every node its
   * children do. Half a drag surviving would be worse than none of it.
   */
  it("takes back every node a refused multi-node drag moved", () => {
    const design = store(placed());

    dragTo(design, { api: { x: 140, y: 100 }, client: { x: 40, y: 0 } });
    dragTo(design, { api: { x: 180, y: 100 }, client: { x: 80, y: 0 } });

    design.getState().rollbackDenied("api");

    expect(design.getState().design.layout).toEqual({
      api: { x: 100, y: 100 },
      client: { x: 0, y: 0 },
    });
  });

  /**
   * The same claim `undo` already answers one describe up — "marks what an undo
   * brings back, not just what it removes". A rollback restores through the
   * identical inverses, so it owes the renderer the identical set.
   *
   * It did not pay it. The patch marked the design as it stood BEFORE the
   * rollback, which covers everything an inverse deletes and nothing an inverse
   * restores, so a refused delete put the node back in the document and left it
   * off the screen until an unrelated edit repainted.
   */
  it("marks what a rollback brings back, not just what it removes", () => {
    const design = store();
    design.getState().dispatch({ op: "removeNode", nodeId: "api" }, "removed api");
    design.getState().takeDirty();

    design.getState().rollbackDenied("api");

    const dirty = design.getState().takeDirty();
    expect([...dirty.nodes].sort()).toEqual(["api", "client"]);
    expect([...dirty.edges]).toEqual(["client-api"]);
  });

  /**
   * Two entries, so the merge across them is under test rather than just the
   * last inverse's own set. Scaling a node and then deleting it is an ordinary
   * pair to make inside one unanswered claim.
   */
  it("marks everything a multi-entry rollback touched, not only its last step", () => {
    const design = store();
    design.getState().dispatch(scale(7), "scaled api");
    design.getState().dispatch({ op: "removeNode", nodeId: "api" }, "removed api");
    design.getState().takeDirty();

    design.getState().rollbackDenied("api");

    const dirty = design.getState().takeDirty();
    expect([...dirty.nodes].sort()).toEqual(["api", "client"]);
    expect([...dirty.edges]).toEqual(["client-api"]);
  });

  /**
   * A rollback is one more contributor to the set, never a fresh start: the
   * renderer may not have painted since the last edit, and dropping what it
   * still owes would strand an unrelated node.
   */
  it("keeps dirt the renderer has not taken yet", () => {
    const design = store();
    design.getState().dispatch(scaleClient(3), "scaled the client");
    design.getState().dispatch(scale(7), "scaled the api");

    design.getState().rollbackDenied("api");

    expect([...design.getState().dirty.nodes].sort()).toEqual(["api", "client"]);
  });

  /** The common case, which the old whole-document sweep also covered. */
  it("marks a node whose replica count it took back", () => {
    const design = store();
    design.getState().dispatch(scale(7), "scaled");
    design.getState().takeDirty();

    design.getState().rollbackDenied("api");

    expect([...design.getState().takeDirty().nodes]).toEqual(["api"]);
  });

  /** A design with no room has no locks, and must behave exactly as before. */
  it("is unaffected when there is no room", () => {
    const design = store();

    design.getState().dispatch(scale(7), "scaled");

    expect(design.getState().design.nodes[1]?.replicas).toBe(7);
  });
});

describe("a relayed command", () => {
  it("changes the document without joining your undo stack", () => {
    const design = store();
    design.getState().dispatch(scaleClient(2), "scaled the client");

    design.getState().applyRemotePreview("r1", scale(7), "someone scaled the api");

    expect(design.getState().design.nodes[1]?.replicas).toBe(7);
    // Undo takes back YOUR last edit and leaves theirs standing.
    design.getState().undo();
    expect(design.getState().design.nodes[0]?.replicas).toBe(1);
    expect(design.getState().design.nodes[1]?.replicas).toBe(7);
  });

  /**
   * The limitation step 2.5 accepted, pinned so it is a known shape rather than
   * a surprise.
   *
   * A preview is applied to `design` but not to `history`, so `designAt` — which
   * undo computes its inverse against — does not contain it. When the two edits
   * touch the SAME entity they do not commute, and the undo wins: their in-flight
   * change is clobbered. Step 5's locks are what make this unreachable, by
   * ensuring two people never hold the same node.
   */
  it("can be clobbered by a local undo of the same node, until locks land", () => {
    const design = store();
    design.getState().dispatch(scale(2), "mine");
    design.getState().applyRemotePreview("r1", scale(7), "theirs");

    design.getState().undo();

    expect(design.getState().design.nodes[1]?.replicas).toBe(1);
  });

  /**
   * The liveness half: applied, visible, and deliberately NOT in the log. It has
   * no position to be logged at, and `history` must stay dense for `designAt`.
   */
  it("is applied but unlogged until a position arrives", () => {
    const design = store();

    design.getState().applyRemotePreview("r1", scale(7), "theirs");

    expect(design.getState().design.nodes[1]?.replicas).toBe(7);
    expect(design.getState().history).toEqual([]);
    expect(design.getState().pendingRemote).toHaveLength(1);
  });

  it("joins the log at the position Postgres gave it, without applying twice", () => {
    const design = store();
    design.getState().applyRemotePreview("r1", scale(7), "theirs");

    design.getState().confirmRemote([persisted("r1", 1)]);

    expect(design.getState().design.nodes[1]?.replicas).toBe(7);
    expect(design.getState().history.at(-1)?.logPosition).toBe(1);
    expect(design.getState().pendingRemote).toEqual([]);
  });

  /** A resume, or joining between somebody's relay and their save. */
  it("applies a persisted command it never previewed", () => {
    const design = store();

    design.getState().confirmRemote([persisted("r1", 1)]);

    expect(design.getState().design.nodes[1]?.replicas).toBe(7);
    expect(design.getState().history).toHaveLength(1);
  });

  it("is already saved, so this client will not send it back", () => {
    const design = store();

    design.getState().confirmRemote([persisted("r1", 1)]);

    expect(design.getState().persistedThrough).toBe(1);
    expect(pendingHistory(design.getState())).toEqual([]);
  });

  /**
   * The renumbering, and the reason it exists. Both clients numbered their next
   * edit 1, because both believed the tip was 0. Theirs saved first, so mine
   * moves up behind it — which is also what leaves `expectedTip` correct, so my
   * own save is not refused as stale for a conflict that has been resolved.
   */
  it("makes room for local work that assumed the same position", () => {
    const design = store();
    design.getState().dispatch(scale(2), "mine");
    expect(design.getState().history.at(-1)?.logPosition).toBe(1);

    design.getState().confirmRemote([persisted("r1", 1)]);

    expect(design.getState().history.map((each) => each.logPosition)).toEqual([1, 2]);
    expect(design.getState().history[0]?.label).toBe("theirs");
    expect(design.getState().history[1]?.label).toBe("mine");
    expect(design.getState().persistedThrough).toBe(1);
    expect(pendingHistory(design.getState()).map((each) => each.logPosition)).toEqual([2]);
  });

  it("moves the undo stack with the entries it renumbered", () => {
    const design = store();
    design.getState().dispatch(scale(2), "mine");

    design.getState().confirmRemote([persisted("r1", 1)]);

    expect(design.getState().undoable.at(-1)?.logPosition).toBe(2);
    // And it still takes back the right edit.
    design.getState().undo();
    expect(design.getState().design.nodes[1]?.replicas).toBe(7);
  });

  /**
   * A resume can hand back a command that also arrived live. Applying it twice
   * is wrong for anything a later command builds on, and free to prevent.
   */
  it("ignores one it has already logged", () => {
    const design = store();
    design.getState().confirmRemote([persisted("r1", 1)]);

    design.getState().confirmRemote([persisted("r2", 1, scale(9), "theirs again")]);

    expect(design.getState().design.nodes[1]?.replicas).toBe(7);
    expect(design.getState().history).toHaveLength(1);
  });

  it("ignores a preview it has already applied", () => {
    const design = store();
    design.getState().applyRemotePreview("r1", scale(7), "theirs");

    design.getState().applyRemotePreview("r1", scale(9), "theirs again");

    expect(design.getState().design.nodes[1]?.replicas).toBe(7);
    expect(design.getState().pendingRemote).toHaveLength(1);
  });

  it("survives a command that does not hold, rather than crashing the page", () => {
    const design = store();
    const loggedError = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(() => {
      design
        .getState()
        .applyRemotePreview("r1", { op: "setReplicas", nodeId: "ghost", replicas: 3 }, "x");
    }).not.toThrow();

    expect(design.getState().history).toEqual([]);
    expect(design.getState().pendingRemote).toEqual([]);
    expect(loggedError).toHaveBeenCalledOnce();
    loggedError.mockRestore();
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
    const design = store();
    [10, 20, 30, 40].forEach((x) => {
      drag(design, "drag-1", x);
    });

    expect(design.getState().history).toHaveLength(1);
    expect(design.getState().design.layout?.api).toEqual({ x: 40, y: 0 });
  });

  // Also the property that made the folded entry's inverse free: it is
  // recomputed from that entry's pre-state, which is the design before the
  // whole gesture, so nothing has to remember the first command's inverse.
  it("undoes the whole drag at once, back to where it started", () => {
    const design = store();
    design.getState().dispatch({ op: "move", nodeId: "api", to: { x: 5, y: 5 } }, "placed");
    [10, 20, 30].forEach((x) => {
      drag(design, "drag-1", x);
    });

    design.getState().undo();

    expect(design.getState().design.layout?.api).toEqual({ x: 5, y: 5 });
  });

  it("keeps two drags of the same node apart", () => {
    const design = store();
    drag(design, "drag-1", 10);
    drag(design, "drag-2", 20);

    expect(design.getState().history).toHaveLength(2);
  });

  it("does not fold across an unkeyed command in between", () => {
    const design = store();
    drag(design, "drag-1", 10);
    design.getState().dispatch(scale(4), "scaled");
    drag(design, "drag-1", 20);

    expect(design.getState().history).toHaveLength(3);
  });

  /**
   * What replaced `isAtHistoryTip`. The old guard was about a cursor sitting
   * behind entries still in the array; with nothing to sit behind, the risk is
   * the opposite one — the last entry is now an UNDO, and folding a drag into
   * it would rewrite a reversal as a move. `undo` clearing `coalesceKey` is
   * what stops it.
   */
  it("does not fold into an undo entry, even under the same gesture key", () => {
    const design = store();
    drag(design, "drag-1", 10);
    design.getState().undo();
    drag(design, "drag-1", 20);

    expect(design.getState().history).toHaveLength(3);
    expect(design.getState().history[1]?.label).toBe("undid moved node");
    expect(design.getState().design.layout?.api).toEqual({ x: 20, y: 0 });
  });
});

/**
 * A design with a persisted log opens holding a WINDOW of it, not the whole
 * thing — the store copies `history` on every dispatch, so seeding ten thousand
 * entries would put that copy in the path of every keystroke
 * (`docs/MILESTONE-16.md`). The cost is that `history[0]` is no longer position
 * 1, and everything that turned an index into a position has to know.
 */
describe("a seeded window", () => {
  const seeded = (from: number, count: number) => {
    const opened = chain();
    const entries: HistoryEntry[] = Array.from({ length: count }, (_, index) => ({
      logPosition: from + index,
      createdAt: "2026-01-01T00:00:00.000Z",
      command: scale(index + 2),
      label: `scaled to ${(index + 2).toString()}`,
    }));

    return createDesignStore(
      applyCommands(
        opened,
        entries.map((e) => e.command),
      ).design,
      createDefaultWorkload("client"),
      {
        now: () => "2026-01-01T00:00:00.000Z",
        seed: { base: opened, basePosition: from - 1, history: entries },
      },
    );
  };

  it("opens with the window already persisted, and nothing to undo", () => {
    const design = seeded(801, 3);
    const state = design.getState();

    expect(state.basePosition).toBe(800);
    expect(state.history).toHaveLength(3);
    expect(state.persistedThrough).toBe(803);
    expect(pendingHistory(state)).toEqual([]);
    // The record survives a reload; taking back your own edits does not.
    expect(canUndo(state)).toBe(false);
  });

  it("numbers a new entry from the window's tip, not from its length", () => {
    const design = seeded(801, 3);
    design.getState().dispatch(scale(42), "scaled to 42");

    expect(design.getState().history.at(-1)?.logPosition).toBe(804);
  });

  it("reconstructs points inside the window, and clamps below it", () => {
    const design = seeded(801, 3);
    const state = design.getState();

    expect(designAt(state, 800).nodes[1]?.replicas).toBe(1);
    expect(designAt(state, 801).nodes[1]?.replicas).toBe(2);
    expect(designAt(state, 803).nodes[1]?.replicas).toBe(4);
    // Position 700 is outside what this store holds. `base` rather than a
    // wrong answer — callers generate positions from `basePosition` up.
    expect(designAt(state, 700)).toEqual(state.base);
  });

  it("undoes an entry it was seeded with, not just one it made", () => {
    const design = seeded(801, 3);
    design.getState().dispatch(scale(42), "scaled to 42");

    design.getState().undo();

    expect(design.getState().design.nodes[1]?.replicas).toBe(4);
    expect(design.getState().history.at(-1)?.undoesLogPosition).toBe(804);
  });

  it("sends only what the server has not got", () => {
    const design = seeded(801, 2);
    design.getState().dispatch(scale(9), "scaled to 9");
    design.getState().dispatch(scale(10), "scaled to 10");

    expect(pendingHistory(design.getState()).map((entry) => entry.logPosition)).toEqual([803, 804]);

    design.getState().markPersisted([{ logPosition: 803, createdAt: "2026-08-12T00:00:00.000Z" }]);
    expect(pendingHistory(design.getState()).map((entry) => entry.logPosition)).toEqual([804]);
  });

  /**
   * A save that lands out of order must not walk the mark backwards and
   * re-send entries the server already holds.
   */
  it("never moves the persisted mark backwards", () => {
    const design = seeded(801, 2);
    design.getState().dispatch(scale(9), "scaled to 9");

    design.getState().markPersisted([{ logPosition: 803, createdAt: "2026-08-12T00:00:00.000Z" }]);
    design.getState().markPersisted([{ logPosition: 801, createdAt: "2026-08-12T00:00:00.000Z" }]);

    expect(design.getState().persistedThrough).toBe(803);
  });
});

describe("load", () => {
  it("re-points a workload whose source is not in the incoming design", () => {
    // Found in the browser: the store is built with a workload aimed at the
    // seed design's node, then a restored draft replaces the design underneath
    // it. The dangling source injected no traffic at all, which reads as a
    // broken solver rather than a broken reference.
    const design = store();
    const other: Design = {
      schema: "sdc/design@1",
      id: "design-2",
      title: "Other",
      nodes: [{ id: "elsewhere", component: "traffic.client", replicas: 1 }],
      edges: [],
    };

    design.getState().load(other);

    expect(design.getState().workload.segments[0]?.source).toBe("elsewhere");
  });

  it("leaves a workload alone when its source still resolves", () => {
    const design = store();
    const before = design.getState().workload;

    design.getState().load(chain());

    expect(design.getState().workload).toBe(before);
  });

  it("takes an incoming workload over the one already here", () => {
    const design = store();

    design.getState().load(chain(), { rps: 7500, segments: [] });

    expect(design.getState().workload.rps).toBe(7500);
  });

  it("re-points an INCOMING workload too, not just the resident one", () => {
    // An incoming workload used to be taken verbatim, which was safe only
    // while no storage path carried one. Both do now, so a design saved
    // before a node was deleted arrives naming it — and a dangling source
    // injects no traffic, the same silent failure the resident case fixes.
    const design = store();

    design.getState().load(chain(), {
      rps: 2000,
      segments: [{ id: "default", label: "User traffic", source: "deleted", rate: { share: 1 } }],
    });

    expect(design.getState().workload.segments[0]?.source).toBe(chain().nodes[0]?.id);
  });
});

describe("designAt", () => {
  /**
   * Undo was its only caller since Phase 1, so what it does at an arbitrary
   * point was implied by one walk backwards and never asserted. The history
   * rail reads it at every point at once, and undo now reads exactly one — the
   * position before whatever it is reversing.
   */
  it("reconstructs the design at any point in the log", () => {
    const design = store();
    [2, 5, 9].forEach((replicas, index) => {
      design.getState().dispatch(scale(replicas), `scaled to ${replicas.toString()}`, {
        // Distinct keys, or the three fold into one entry.
        coalesceKey: `step-${index.toString()}`,
      });
    });

    const state = design.getState();

    // `0` is the design before any command — the one position no entry holds.
    expect(designAt(state, 0).nodes[1]?.replicas).toBe(1);
    expect(designAt(state, 1).nodes[1]?.replicas).toBe(2);
    expect(designAt(state, 2).nodes[1]?.replicas).toBe(5);
    expect(designAt(state, 3).nodes[1]?.replicas).toBe(9);
  });

  it("agrees with the live design at the tip", () => {
    const design = store();
    design.getState().dispatch(scale(7), "scaled");

    const state = design.getState();

    // The property the rail depends on: replaying the whole log and holding the
    // design are the same answer, or "now" would render differently from the
    // last entry beside it. It has to survive an undo too, since an undo now
    // extends the log rather than stepping back over it.
    expect(canonicalDesignForm(designAt(state, state.history.length))).toBe(
      canonicalDesignForm(state.design),
    );

    design.getState().undo();
    const undone = design.getState();

    expect(canonicalDesignForm(designAt(undone, undone.history.length))).toBe(
      canonicalDesignForm(undone.design),
    );
  });

  it("replays from the nearest snapshot rather than from the base", () => {
    // Snapshots land every 50 entries and exist to bound replay. Crossing one
    // is the case where an off-by-one in which side `snapshot` falls on would
    // show up — every design after it would be one command behind.
    const design = store();
    Array.from({ length: 60 }, (_, index) => index).forEach((index) => {
      design
        .getState()
        .dispatch(scale(index + 1), "scaled", { coalesceKey: `s${index.toString()}` });
    });

    const state = design.getState();
    const snapshotPosition = state.history.find(
      (entry) => entry.snapshot !== undefined,
    )?.logPosition;

    expect(snapshotPosition).toBe(50);
    expect(designAt(state, 50).nodes[1]?.replicas).toBe(50);
    expect(designAt(state, 51).nodes[1]?.replicas).toBe(51);
  });
});

describe("undo", () => {
  it("puts the design back exactly", () => {
    const design = store();
    const before = canonicalDesignForm(design.getState().design);

    design.getState().dispatch(scale(9), "scaled api");
    design.getState().undo();

    expect(canonicalDesignForm(design.getState().design)).toBe(before);
  });

  it("restores what a cascading delete took with it", () => {
    // The case an inverse-op undo has to carry state for: removing a node
    // deletes its edges, and replay brings them back without the command
    // having recorded them.
    const design = store();
    const before = canonicalDesignForm(design.getState().design);

    design.getState().dispatch({ op: "removeNode", nodeId: "api" }, "removed api");
    expect(design.getState().design.edges).toEqual([]);

    design.getState().undo();

    expect(canonicalDesignForm(design.getState().design)).toBe(before);
  });

  it("walks back through several commands one at a time", () => {
    const design = store();
    [1, 2, 3].forEach((replicas) => design.getState().dispatch(scale(replicas), `scaled`));

    design.getState().undo();
    expect(design.getState().design.nodes.find((each) => each.id === "api")?.replicas).toBe(2);

    design.getState().undo();
    expect(design.getState().design.nodes.find((each) => each.id === "api")?.replicas).toBe(1);
  });

  /**
   * Invariant 3 after an undo, through the whole path rather than at
   * `applyCommand` alone: the key was never there, so putting it back means
   * removing it — and `params` goes with it rather than being left `{}`.
   *
   * This is the one the twelfth command exists for. Without `unsetParam` the
   * only expressible inverse writes the resolved default into the design, which
   * is the sparseness violation the phase set out to make impossible.
   */
  it("removes a param key it had to invent, rather than writing the default back", () => {
    const design = normalisingStore();
    design.getState().dispatch(setParam("concurrency", 256), "set concurrency");

    design.getState().undo();

    expect(paramsOf(design)).toBeUndefined();
    expect(design.getState().history.at(-1)?.command).toEqual({
      op: "unsetParam",
      nodeId: "api",
      key: "concurrency",
    });
  });

  it("does nothing at the start of history", () => {
    const design = store();
    const before = canonicalDesignForm(design.getState().design);

    design.getState().undo();
    design.getState().undo();

    expect(canonicalDesignForm(design.getState().design)).toBe(before);
    expect(design.getState().history).toEqual([]);
    expect(canUndo(design.getState())).toBe(false);
  });
});

describe("redo", () => {
  it("returns the design it undid", () => {
    const design = store();
    design.getState().dispatch(scale(7), "scaled api");
    const after = canonicalDesignForm(design.getState().design);

    design.getState().undo();
    design.getState().redo();

    expect(canonicalDesignForm(design.getState().design)).toBe(after);
    expect(canRedo(design.getState())).toBe(false);
  });

  it("does nothing with nothing undone", () => {
    const design = store();
    design.getState().dispatch(scale(7), "scaled api");
    design.getState().redo();

    expect(design.getState().history).toHaveLength(1);
    expect(design.getState().design.nodes.find((each) => each.id === "api")?.replicas).toBe(7);
  });

  it("walks forward through several undos in the order they were made", () => {
    const design = store();
    design.getState().dispatch(scale(2), "scaled to 2");
    design.getState().dispatch(scale(3), "scaled to 3");

    design.getState().undo();
    design.getState().undo();
    expect(design.getState().design.nodes.find((each) => each.id === "api")?.replicas).toBe(1);

    design.getState().redo();
    expect(design.getState().design.nodes.find((each) => each.id === "api")?.replicas).toBe(2);

    design.getState().redo();
    expect(design.getState().design.nodes.find((each) => each.id === "api")?.replicas).toBe(3);
    expect(canRedo(design.getState())).toBe(false);
  });

  /**
   * The case the old cursor could not express and the reason a redo reverses
   * the UNDO entry rather than re-applying the original command: after a redo,
   * the thing on top of the undo stack is the redo entry itself, so undo needs
   * no special case for it.
   */
  it("leaves undo working afterwards", () => {
    const design = store();
    design.getState().dispatch(scale(7), "scaled api");
    const opened = canonicalDesignForm(designAt(design.getState(), 0));

    design.getState().undo();
    design.getState().redo();
    expect(canUndo(design.getState())).toBe(true);

    design.getState().undo();

    expect(canonicalDesignForm(design.getState().design)).toBe(opened);
  });

  it("is discarded by an edit made after an undo", () => {
    const design = store();
    design.getState().dispatch(scale(2), "scaled to 2");
    design.getState().dispatch(scale(3), "scaled to 3");
    design.getState().undo();
    design.getState().dispatch(scale(8), "scaled to 8");

    expect(canRedo(design.getState())).toBe(false);
  });
});

/**
 * The reason this phase exists. `dispatch` used to do
 * `history.slice(0, cursor + 1)`, which is correct with one editor and a
 * data-loss bug with two: undo then type, and everything the other person did
 * in between is gone from the log rather than merely off screen
 * (`docs/MILESTONE-15.md`).
 */
describe("the log is append-only", () => {
  it("keeps every entry when an edit follows an undo", () => {
    const design = store();
    design.getState().dispatch(scale(2), "scaled to 2");
    design.getState().dispatch(scale(3), "scaled to 3");
    design.getState().undo();
    design.getState().dispatch(scale(8), "scaled to 8");

    expect(design.getState().history.map((entry) => entry.label)).toEqual([
      "scaled to 2",
      "scaled to 3",
      "undid scaled to 3",
      "scaled to 8",
    ]);
  });

  it("never reuses a position, so an entry is identified by one for good", () => {
    const design = store();
    design.getState().dispatch(scale(2), "scaled to 2");
    design.getState().undo();
    design.getState().dispatch(scale(8), "scaled to 8");
    design.getState().undo();
    design.getState().redo();

    expect(design.getState().history.map((entry) => entry.logPosition)).toEqual([1, 2, 3, 4, 5]);
  });

  it("names what it reversed, and a redo names the undo rather than the edit", () => {
    const design = store();
    design.getState().dispatch(scale(2), "scaled to 2");
    design.getState().undo();
    design.getState().redo();

    expect(
      design.getState().history.map((entry) => [entry.label, entry.undoesLogPosition]),
    ).toEqual([
      ["scaled to 2", undefined],
      ["undid scaled to 2", 1],
      // 2, not 1 — every entry is named by at most one later entry, which is
      // what keeps `undoesLogPosition` a chain rather than a set.
      ["redid scaled to 2", 2],
    ]);
  });

  it("carries the original edit's label however many times it is reversed", () => {
    const design = store();
    design.getState().dispatch(scale(2), "scaled to 2");
    [0, 1, 2].forEach(() => {
      design.getState().undo();
      design.getState().redo();
    });

    expect(design.getState().history.at(-1)?.label).toBe("redid scaled to 2");
  });

  /**
   * The one that would catch a wrong stack. Each press is asserted against what
   * a cursor over a truncating log would have shown, so "behaves exactly as it
   * does today from a user's seat" is pinned rather than argued — and the tail
   * of it is the sequence the old code got right only by discarding entries.
   */
  it("lands where a cursor would have, through edits and reversals interleaved", () => {
    const design = store();
    const replicas = () =>
      design.getState().design.nodes.find((each) => each.id === "api")?.replicas;

    design.getState().dispatch(scale(2), "scaled to 2");
    design.getState().dispatch(scale(3), "scaled to 3");
    design.getState().dispatch(scale(4), "scaled to 4");
    expect(replicas()).toBe(4);

    design.getState().undo();
    expect(replicas()).toBe(3);
    design.getState().undo();
    expect(replicas()).toBe(2);

    design.getState().redo();
    expect(replicas()).toBe(3);

    // An edit here buries the redo of "scaled to 4" without deleting it.
    design.getState().dispatch(scale(9), "scaled to 9");
    expect(canRedo(design.getState())).toBe(false);

    design.getState().undo();
    expect(replicas()).toBe(3);
    design.getState().undo();
    expect(replicas()).toBe(2);
    design.getState().undo();
    expect(replicas()).toBe(1);
    expect(canUndo(design.getState())).toBe(false);

    design.getState().redo();
    expect(replicas()).toBe(2);
  });

  /**
   * An undo is an ordinary entry carrying an ordinary command, which is the
   * whole point: `designAt` replays it like any other, so the timeline can show
   * the design at a point that only exists because someone pressed undo.
   */
  it("replays through an undo entry like any other", () => {
    const design = store();
    design.getState().dispatch(scale(2), "scaled to 2");
    design.getState().dispatch(scale(3), "scaled to 3");
    design.getState().undo();

    const state = design.getState();

    expect(designAt(state, 2).nodes[1]?.replicas).toBe(3);
    expect(designAt(state, 3).nodes[1]?.replicas).toBe(2);
  });
});

describe("snapshots", () => {
  const longSession = () => {
    const design = store();
    Array.from({ length: 120 }, (_, index) =>
      design.getState().dispatch(scale(index + 1), `scaled to ${index + 1}`),
    );
    return design;
  };

  it("lands every fiftieth entry, so replay does not restart from the base", () => {
    const withSnapshot = longSession()
      .getState()
      .history.filter((entry) => entry.snapshot !== undefined)
      .map((entry) => entry.logPosition);

    expect(withSnapshot).toEqual([50, 100]);
  });

  it("replays correctly across one", () => {
    // The off-by-one this design invites: `snapshot` holds the design AFTER its
    // own command, so replay must apply everything strictly after it. Read the
    // other way, every design past entry 50 comes back one command stale.
    const design = longSession();
    design.getState().undo();

    expect(design.getState().design.nodes.find((each) => each.id === "api")?.replicas).toBe(119);
  });

  it("replays correctly back to before the first one", () => {
    const design = longSession();
    Array.from({ length: 100 }, () => design.getState().undo());

    expect(design.getState().design.nodes.find((each) => each.id === "api")?.replicas).toBe(20);
  });
});

describe("the dirty set", () => {
  it("accumulates until it is taken", () => {
    const design = store();
    design.getState().dispatch(scale(2), "scaled api");
    design.getState().dispatch({ op: "addNode", node: node("cache") }, "added cache");

    expect([...design.getState().dirty.nodes].sort()).toEqual(["api", "cache"]);
  });

  it("empties when taken, so the next frame starts clean", () => {
    const design = store();
    design.getState().dispatch(scale(2), "scaled api");

    expect([...design.getState().takeDirty().nodes]).toEqual(["api"]);
    expect([...design.getState().dirty.nodes]).toEqual([]);
  });

  it("marks what an undo brings back, not just what it removes", () => {
    const design = store();
    design.getState().dispatch({ op: "removeNode", nodeId: "api" }, "removed api");
    design.getState().takeDirty();

    design.getState().undo();

    const dirty = design.getState().takeDirty();
    expect([...dirty.nodes].sort()).toEqual(["api", "client"]);
    expect([...dirty.edges]).toEqual(["client-api"]);
  });
});

describe("load", () => {
  const other = (): Design => ({
    schema: "sdc/design@1",
    id: "design-2",
    title: "Other",
    nodes: [node("worker")],
    edges: [],
  });

  it("drops a history that would no longer apply", () => {
    const design = store();
    design.getState().dispatch(scale(3), "scaled api");
    design.getState().load(other());

    expect(design.getState().history).toEqual([]);
    expect(canUndo(design.getState())).toBe(false);
    expect(canRedo(design.getState())).toBe(false);
  });

  it("dirties the outgoing design as well as the incoming one", () => {
    const design = store();
    design.getState().takeDirty();
    design.getState().load(other());

    expect([...design.getState().dirty.nodes].sort()).toEqual(["api", "client", "worker"]);
  });
});

describe("readOnly", () => {
  const readOnlyStore = (design: Design = chain()) =>
    createDesignStore(design, createDefaultWorkload("client"), {
      now: () => "2026-01-01T00:00:00.000Z",
      readOnly: true,
    });

  it("ignores a dispatch instead of applying it", () => {
    const design = readOnlyStore();
    design.getState().dispatch(scale(4), "scaled api to 4");

    expect(design.getState().design.nodes.find((each) => each.id === "api")?.replicas).toBe(1);
    expect(design.getState().history).toEqual([]);
  });

  it("leaves undo and redo as no-ops", () => {
    // A read-only store can never actually accumulate history — `dispatch`
    // above is what would, and it's already blocked — so this exercises the
    // guard's safety (no throw, no state change) rather than a scenario the
    // app itself can reach.
    const design = readOnlyStore();

    design.getState().undo();
    design.getState().redo();

    expect(design.getState().history).toEqual([]);
  });

  it("ignores setWorkload", () => {
    const design = readOnlyStore();
    const before = design.getState().workload;

    design.getState().setWorkload(createDefaultWorkload("api"));

    expect(design.getState().workload).toBe(before);
  });

  it("still allows load, since that is how the document is seeded at all", () => {
    const design = readOnlyStore();
    const replacement: Design = { ...chain(), title: "Replacement" };

    design.getState().load(replacement);

    expect(design.getState().design.title).toBe("Replacement");
  });

  it("starts with no rejection to report", () => {
    expect(readOnlyStore().getState().rejection).toBeNull();
  });

  it("records a rejection with the label of what was attempted, and why", () => {
    const design = readOnlyStore();

    design.getState().dispatch(scale(4), "scaled api to 4");

    expect(design.getState().rejection).toEqual({
      label: "scaled api to 4",
      reason: "read-only",
      holderConnectionId: null,
      occurrence: 1,
    });
  });

  it("bumps occurrence on every rejection, even a repeat of the same label", () => {
    const design = readOnlyStore();

    design.getState().undo();
    design.getState().undo();
    design.getState().redo();

    expect(design.getState().rejection?.occurrence).toBe(3);
    expect(design.getState().rejection?.label).toBe("redo");
  });
});
