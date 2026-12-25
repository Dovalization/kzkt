import { toCanonicalDesignForm } from "kzkt/design/canonical-form";
import { applyCommands } from "kzkt/design/commands";
import { normaliseParamCommand } from "kzkt/design/param-command";
import { buildComponentRegistry } from "kzkt/registry/loader";
import {
  buildDefaultWorkload,
  readWriteRequestClassesFrom,
  withRequestClassAdded,
  withRequestClassRemoved,
  withShare,
} from "kzkt/simulation/workload";
import { describe, expect, it, vi } from "vitest";

import { canRedo, canUndo, createDesignStore, designAt, pendingHistory } from "@/design/store";

import { withTextParamOn } from "../fixtures/text-param";

import type { Design, Edge, NodeInstance } from "kzkt/design/design";
import type { Command, HistoryEntry } from "kzkt/design/history";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * The store drives headlessly — no React, no canvas. That is the point of
 * building on `zustand/vanilla` rather than `create`, and this suite is the
 * evidence it holds.
 */

const node = (id: string): NodeInstance => ({ id, componentId: "app-server", replicas: 1 });

const edge = (id: string, from: string, to: string): Edge => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: { byRequestClass: { default: 1 } },
});

const chain = (): Design => ({
  title: "Chain",
  nodes: [{ id: "client", componentId: "client", replicas: 1 }, node("api")],
  edges: [edge("client-api", "client", "api")],
});

/** A fixed clock: `HistoryEntry.createdAt` is the only non-determinism in here. */
const store = (design: Design = chain()) =>
  createDesignStore(design, buildDefaultWorkload("client"), {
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
 * actually authored. `app-server` declares `serviceTimeMs` at 12 and
 * `concurrency` at 128.
 */
const COMPONENTS = withTextParamOn(buildComponentRegistry(), "app-server");

const normalisingStore = (design: Design = chain()) =>
  createDesignStore(design, buildDefaultWorkload("client"), {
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
    const before = toCanonicalDesignForm(design.getState().design);

    design.getState().dispatch(setParam("concurrency", 256), "set concurrency");
    expect(toCanonicalDesignForm(design.getState().design)).not.toBe(before);

    design.getState().dispatch(setParam("concurrency", 128), "set concurrency");
    expect(toCanonicalDesignForm(design.getState().design)).toBe(before);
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
const withConcurrencyDefault = (value: number): ReadonlyMap<string, ComponentDefinition> => {
  const original = COMPONENTS.get("app-server");
  if (!original) throw new Error("the corpus no longer has app-server");

  return new Map(COMPONENTS).set("app-server", {
    ...original,
    params: original.params.map((spec) =>
      spec.key === "concurrency" && spec.kind === "number" ? { ...spec, default: value } : spec,
    ),
  });
};

/**
 * Why normalisation lives at dispatch and not inside `applyCommand`
 * (Phase 15 step 0), fixed rather than argued from the code.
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
      .get("app-server")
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

    expect(toCanonicalDesignForm(replayed)).toBe(toCanonicalDesignForm(authored));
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
    const drifted = createDesignStore(chain(), buildDefaultWorkload("client"), {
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

describe("the source of a figure", () => {
  const measured = (): Design => ({
    ...chain(),
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      {
        ...node("api"),
        params: { replicaCapacityRps: 400 },
        provenance: { replicaCapacityRps: { source: "measured" } },
      },
    ],
  });
  const apiOf = (target: ReturnType<typeof store>) =>
    target.getState().design.nodes.find((each) => each.id === "api");

  it("goes when a user types over the figure, and one undo puts both back", () => {
    const design = store(measured());
    [4, 45, 450].forEach((value) => {
      design
        .getState()
        .dispatch({ op: "setParam", nodeId: "api", key: "replicaCapacityRps", value }, "set rps", {
          coalesceKey: "api:replicaCapacityRps",
        });
    });

    expect(apiOf(design)?.params).toEqual({ replicaCapacityRps: 450 });
    expect(apiOf(design)).not.toHaveProperty("provenance");

    design.getState().undo();

    expect(design.getState().design).toStrictEqual(measured());

    design.getState().redo();

    expect(apiOf(design)?.params).toEqual({ replicaCapacityRps: 450 });
    expect(apiOf(design)).not.toHaveProperty("provenance");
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
 * (Phase 16). The cost is that `history[0]` is no longer position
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
      buildDefaultWorkload("client"),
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

  describe("an edit that cannot be undone", () => {
    /** The log says that `api` got two replicas, and the node is not on the board any more. */
    const openWithLostNode = (edits: number) => {
      const onNotReversed = vi.fn();
      const design = createDesignStore(chain(), buildDefaultWorkload("client"), { onNotReversed });
      design.getState().dispatch(scaleClient(5), "scaled the client");
      design.getState().dispatch(scale(2), "scaled the api");
      const [first, ...rest] = design.getState().undoable;
      const isAlone = edits === 1;
      design.setState((state) => ({
        design: applyCommands(state.design, [{ op: "removeNode", nodeId: "api" }]).design,
        undoable: isAlone || !first ? rest : [first, ...rest],
      }));
      return { design, onNotReversed };
    };

    it("leaves the stack, says so, and the one below it can be undone", () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const { design, onNotReversed } = openWithLostNode(2);
      const before = design.getState().design;

      design.getState().undo();
      expect(design.getState().design).toBe(before);
      expect(onNotReversed).toHaveBeenCalledExactlyOnceWith({
        direction: "undo",
        editLabel: "scaled the api",
        hasNext: true,
      });
      expect(canRedo(design.getState())).toBe(false);

      design.getState().undo();
      expect(design.getState().design.nodes.find(({ id }) => id === "client")?.replicas).toBe(1);
      expect(onNotReversed).toHaveBeenCalledOnce();
      expect(log).toHaveBeenCalledOnce();
      log.mockRestore();
    });

    it("says when nothing is below it", () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const { design, onNotReversed } = openWithLostNode(1);
      design.getState().undo();

      expect(onNotReversed).toHaveBeenCalledWith(expect.objectContaining({ hasNext: false }));
      expect(canUndo(design.getState())).toBe(false);
      log.mockRestore();
    });

    it("is the same for a redo", () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const onNotReversed = vi.fn();
      const design = createDesignStore(chain(), buildDefaultWorkload("client"), { onNotReversed });
      design.getState().dispatch(scale(2), "scaled the api");
      design.getState().undo();
      design.setState((state) => ({
        design: applyCommands(state.design, [{ op: "removeNode", nodeId: "api" }]).design,
      }));
      design.getState().redo();

      expect(onNotReversed).toHaveBeenCalledWith({
        direction: "redo",
        editLabel: "scaled the api",
        hasNext: false,
      });
      expect(canRedo(design.getState())).toBe(false);
      log.mockRestore();
    });
  });

  /**
   * The recovery of last resort: a resume gap wider than the replay buffer, or
   * a save refused as stale. It is `createDesignStore`'s seeding, re-run on a
   * live store, so it has to land in the same state a fresh one would.
   */
  describe("rebasing unsaved work onto a newer document", () => {
    /**
     * `reseed`'s destructive twin, and the reason it exists: a save refused as
     * stale used to be recovered by adopting the server's document and throwing
     * away everything this client had not managed to save. Commands are values
     * (invariant 8), so they can be replayed onto the newer document instead.
     */
    const withUnsaved = (unsaved: Command[]) => {
      const design = store();
      unsaved.forEach((command, index) => {
        design.getState().dispatch(command, `local ${(index + 1).toString()}`);
      });
      return design;
    };

    /** What the server has: somebody else scaled `client` and saved it. */
    const serverAhead = () => {
      const opened = chain();
      const theirs: Command[] = [scaleClient(4)];
      const entries: HistoryEntry[] = theirs.map((command, index) => ({
        logPosition: index + 1,
        createdAt: "2026-01-01T00:00:00.000Z",
        command,
        label: "theirs",
      }));

      return {
        design: applyCommands(opened, theirs).design,
        seed: { base: opened, basePosition: 0, history: entries },
      };
    };

    it("keeps both sides: theirs is adopted and mine is replayed on top", () => {
      const local = withUnsaved([scale(7)]);
      const server = serverAhead();

      const outcome = local
        .getState()
        .rebase(server.design, buildDefaultWorkload("client"), server.seed);

      expect(outcome.replayed).toEqual(["local 1"]);
      expect(outcome.dropped).toEqual([]);

      const settled = local.getState().design;
      expect(settled.nodes.find((each) => each.id === "client")?.replicas).toBe(4);
      expect(settled.nodes.find((each) => each.id === "api")?.replicas).toBe(7);
    });

    it("renumbers the replayed edits above the server's tip, so the next save is not stale", () => {
      const local = withUnsaved([scale(7), scale(8)]);
      const server = serverAhead();

      local.getState().rebase(server.design, buildDefaultWorkload("client"), server.seed);

      const state = local.getState();
      expect(state.persistedThrough).toBe(1);
      expect(state.history.map((entry) => entry.logPosition)).toEqual([1, 2, 3]);
      expect(pendingHistory(state).map((entry) => entry.label)).toEqual(["local 1", "local 2"]);
    });

    it("leaves replayed work undoable, because it is still this client's own", () => {
      const local = withUnsaved([scale(7)]);
      const server = serverAhead();

      local.getState().rebase(server.design, buildDefaultWorkload("client"), server.seed);

      expect(canUndo(local.getState())).toBe(true);
      local.getState().undo();
      expect(local.getState().design.nodes.find((each) => each.id === "api")?.replicas).toBe(1);
      // Undoing mine must not take theirs with it.
      expect(local.getState().design.nodes.find((each) => each.id === "client")?.replicas).toBe(4);
    });

    /**
     * The case the destructive version could not distinguish from the happy
     * one: an edit to a node the newer document no longer has. Reported, not
     * swallowed — a command that vanishes quietly is the same failure in a
     * politer form.
     */
    it("reports an edit the newer document cannot take, and keeps the rest", () => {
      const local = withUnsaved([{ op: "setReplicas", nodeId: "api", replicas: 7 }]);
      const opened = chain();
      const removal: Command = { op: "removeNode", nodeId: "api" };
      const withoutApi = applyCommands(opened, [removal]).design;

      const outcome = local.getState().rebase(withoutApi, buildDefaultWorkload("client"), {
        base: opened,
        basePosition: 0,
        history: [
          {
            logPosition: 1,
            createdAt: "2026-01-01T00:00:00.000Z",
            command: removal,
            label: "removed api",
          },
        ],
      });

      expect(outcome.dropped).toEqual(["local 1"]);
      expect(outcome.replayed).toEqual([]);
      expect(local.getState().design.nodes.some((each) => each.id === "api")).toBe(false);
    });

    it("does not let one unusable edit take the ones behind it down", () => {
      const local = withUnsaved([scale(7), scaleClient(9)]);
      const opened = chain();
      const removal: Command = { op: "removeNode", nodeId: "api" };

      const outcome = local
        .getState()
        .rebase(applyCommands(opened, [removal]).design, buildDefaultWorkload("client"), {
          base: opened,
          basePosition: 0,
          history: [
            {
              logPosition: 1,
              createdAt: "2026-01-01T00:00:00.000Z",
              command: removal,
              label: "removed api",
            },
          ],
        });

      expect(outcome.dropped).toEqual(["local 1"]);
      expect(outcome.replayed).toEqual(["local 2"]);
      expect(local.getState().design.nodes.find((each) => each.id === "client")?.replicas).toBe(9);
    });

    const theirs = () => applyCommands(chain(), [scaleClient(4)]).design;

    it("does not bring back an edit that was undone", () => {
      const local = withUnsaved([scale(7), scale(8)]);
      local.getState().undo();

      const outcome = local.getState().rebase(theirs(), buildDefaultWorkload("client"));
      expect(outcome.replayed).toEqual(["local 1"]);

      local.getState().undo();
      expect(local.getState().design).toEqual(theirs());
      expect(canUndo(local.getState())).toBe(false);
    });

    it("keeps an edit that undo passes over out of the undo", () => {
      const local = store();
      local.getState().dispatch({ op: "setTitle", title: "Orders" }, "renamed", { skipUndo: true });
      local.getState().rebase(theirs(), buildDefaultWorkload("client"));

      expect(local.getState().design.title).toBe("Orders");
      expect(canUndo(local.getState())).toBe(false);
    });

    it("undoes an edit of theirs, however many edits of mine it replayed", () => {
      const local = withUnsaved(Array.from({ length: 60 }, (_, index) => scale(index + 2)));
      const added: Command = { op: "addNode", node: node("cache") };
      local
        .getState()
        .rebase(applyCommands(chain(), [added]).design, buildDefaultWorkload("client"));
      const before = local.getState().design;

      local.getState().dispatch({ op: "setReplicas", nodeId: "cache", replicas: 3 }, "mine");
      local.getState().undo();
      expect(local.getState().design).toEqual(before);
    });

    /** With nothing pending there is nothing to replay, and it is a reseed. */
    it("matches a reseed exactly when this client had saved everything", () => {
      const server = serverAhead();
      const viaRebase = store();
      const viaReseed = store();

      const outcome = viaRebase
        .getState()
        .rebase(server.design, buildDefaultWorkload("client"), server.seed);
      viaReseed.getState().reseed(server.design, buildDefaultWorkload("client"), server.seed);

      expect(outcome).toEqual({ patch: expect.anything(), replayed: [], dropped: [] });
      expect(viaRebase.getState().design).toEqual(viaReseed.getState().design);
      expect(viaRebase.getState().history).toEqual(viaReseed.getState().history);
      expect(viaRebase.getState().persistedThrough).toBe(viaReseed.getState().persistedThrough);
    });
  });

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

      design.getState().reseed(current, buildDefaultWorkload("client"), {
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

      design.getState().reseed(chain(), buildDefaultWorkload("client"), {
        base: chain(),
        basePosition: 900,
        history: [],
      });

      const state = design.getState();
      expect(canUndo(state)).toBe(false);
      expect(pendingHistory(state)).toEqual([]);
      expect(state.persistedThrough).toBe(900);
    });

    /** A document with no log at all still has to be adoptable. */
    it("takes a document whose log starts here", () => {
      const design = seeded(801, 3);

      design.getState().reseed(chain(), buildDefaultWorkload("client"));

      const state = design.getState();
      expect(state.basePosition).toBe(0);
      expect(state.history).toEqual([]);
      expect(state.base).toEqual(state.design);
    });

    /** The row brings the whole document, and the workload is part of it. */
    it("adopts the workload that came with it", () => {
      const design = seeded(801, 3);

      design.getState().reseed(chain(), { ...buildDefaultWorkload("client"), rps: 9999 });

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
      title: "Other",
      nodes: [{ id: "elsewhere", componentId: "client", replicas: 1 }],
      edges: [],
    };

    design.getState().load(other);

    expect(design.getState().workload.requestClasses[0]?.entryNodeId).toBe("elsewhere");
  });

  it("leaves a workload alone when its source still resolves", () => {
    const design = store();
    const before = design.getState().workload;

    design.getState().load(chain());

    expect(design.getState().workload).toBe(before);
  });

  it("takes an incoming workload over the one already here", () => {
    const design = store();

    design.getState().load(chain(), { rps: 7500, requestClasses: [] });

    expect(design.getState().workload.rps).toBe(7500);
  });

  it("keeps an entry that the INCOMING traffic states, also one that is not in the design", () => {
    const design = store();

    design.getState().load(chain(), {
      rps: 2000,
      requestClasses: [
        { id: "default", label: "User traffic", entryNodeId: "deleted", traffic: { share: 1 } },
      ],
    });

    // The person is told, and chooses. A change with no word would be in the file at the next edit.
    expect(design.getState().workload.requestClasses[0]?.entryNodeId).toBe("deleted");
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
    expect(toCanonicalDesignForm(designAt(state, state.history.length))).toBe(
      toCanonicalDesignForm(state.design),
    );

    design.getState().undo();
    const undone = design.getState();

    expect(toCanonicalDesignForm(designAt(undone, undone.history.length))).toBe(
      toCanonicalDesignForm(undone.design),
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
    const before = toCanonicalDesignForm(design.getState().design);

    design.getState().dispatch(scale(9), "scaled api");
    design.getState().undo();

    expect(toCanonicalDesignForm(design.getState().design)).toBe(before);
  });

  it("restores what a cascading delete took with it", () => {
    // The case an inverse-op undo has to carry state for: removing a node
    // deletes its edges, and replay brings them back without the command
    // having recorded them.
    const design = store();
    const before = toCanonicalDesignForm(design.getState().design);

    design.getState().dispatch({ op: "removeNode", nodeId: "api" }, "removed api");
    expect(design.getState().design.edges).toEqual([]);

    design.getState().undo();

    expect(toCanonicalDesignForm(design.getState().design)).toBe(before);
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
    const before = toCanonicalDesignForm(design.getState().design);

    design.getState().undo();
    design.getState().undo();

    expect(toCanonicalDesignForm(design.getState().design)).toBe(before);
    expect(design.getState().history).toEqual([]);
    expect(canUndo(design.getState())).toBe(false);
  });
});

describe("redo", () => {
  it("returns the design it undid", () => {
    const design = store();
    design.getState().dispatch(scale(7), "scaled api");
    const after = toCanonicalDesignForm(design.getState().design);

    design.getState().undo();
    design.getState().redo();

    expect(toCanonicalDesignForm(design.getState().design)).toBe(after);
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
    const opened = toCanonicalDesignForm(designAt(design.getState(), 0));

    design.getState().undo();
    design.getState().redo();
    expect(canUndo(design.getState())).toBe(true);

    design.getState().undo();

    expect(toCanonicalDesignForm(design.getState().design)).toBe(opened);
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
 * (Phase 15).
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
   * does today from a user's seat" is fixed rather than argued — and the tail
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

describe("an edit that stays off the undo stack", () => {
  /**
   * Renaming the document is a mutation nobody reaches for Cmd+Z to reverse —
   * a mistyped name gets retyped. Left on the stack it is worse than useless:
   * it sits between the person and the structural edit they actually meant to
   * undo, so every rename costs an extra Cmd+Z forever after.
   *
   * It stays a `Command` in every other respect, which is the half invariant 8
   * is about — it serialises, relays, persists, and appears in the log with an
   * author. What it gives up is a slot in an affordance built for edits to the
   * SYSTEM.
   */
  const renamed = () => {
    const design = store();
    design.getState().dispatch(scale(4), "scaled to 4");
    design.getState().dispatch({ op: "setTitle", title: "Payments path" }, "renamed design", {
      skipUndo: true,
    });
    return design;
  };

  it("applies and logs the edit like any other", () => {
    const state = renamed().getState();

    expect(state.design.title).toBe("Payments path");
    expect(state.history.map((entry) => entry.label)).toEqual(["scaled to 4", "renamed design"]);
  });

  it("leaves undo pointing at the edit before it", () => {
    const design = renamed();

    expect(design.getState().undoable.map((target) => target.editLabel)).toEqual(["scaled to 4"]);

    // One Cmd+Z reaches the replica change, not the rename.
    design.getState().undo();
    expect(design.getState().design.nodes[1]?.replicas).toBe(1);
    expect(design.getState().design.title).toBe("Payments path");
  });

  /**
   * An ordinary edit clears the redo stack, because redoing past it would
   * replay onto a design it was never computed against. A `skipUndo` command
   * never entered the stack, so it has no business emptying the other one.
   */
  it("does not discard a pending redo", () => {
    const design = store();
    design.getState().dispatch(scale(4), "scaled to 4");
    design.getState().undo();
    expect(canRedo(design.getState())).toBe(true);

    design.getState().dispatch({ op: "setTitle", title: "Payments path" }, "renamed design", {
      skipUndo: true,
    });

    expect(canRedo(design.getState())).toBe(true);
  });
});

describe("undo of a removed or added request class gives the shares back", () => {
  const classOf = (id: string, traffic: { share: number } | { rps: number }) => ({
    id,
    label: id,
    entryNodeId: "client",
    traffic,
  });
  const start = {
    ...buildDefaultWorkload("client"),
    requestClasses: [
      classOf("a", { share: 0.4 }),
      classOf("b", { share: 0.2 }),
      classOf("c", { share: 0.4 }),
      classOf("batch", { rps: 40 }),
    ],
  };
  const open = () => createDesignStore(chain(), start, {});
  const trafficOf = (design: ReturnType<typeof open>) =>
    design
      .getState()
      .workload.requestClasses.map((each) =>
        "share" in each.traffic ? Math.round(each.traffic.share * 1e6) / 1e4 : "fixed",
      );
  const removeC = (design: ReturnType<typeof open>) => {
    const { workload, setWorkload } = design.getState();
    setWorkload(withRequestClassRemoved(workload, "c"));
  };

  it("gives each share back, and undo, redo and undo again agree", () => {
    const design = open();
    removeC(design);
    expect(trafficOf(design)).toEqual([66.6667, 33.3333, "fixed"]);

    design.getState().undo();
    expect(trafficOf(design)).toEqual([40, 20, 40, "fixed"]);
    expect(design.getState().workload.requestClasses).toEqual(start.requestClasses);

    design.getState().redo();
    expect(trafficOf(design)).toEqual([66.6667, 33.3333, "fixed"]);

    design.getState().undo();
    expect(design.getState().workload.requestClasses).toEqual(start.requestClasses);
  });

  it("fills the base rate when a share was typed before the undo", () => {
    const design = open();
    removeC(design);
    const { workload, setWorkload } = design.getState();
    setWorkload(withShare(workload, "a", 0.9));

    design.getState().undo();
    expect(trafficOf(design)).toEqual([54, 6, 40, "fixed"]);

    design.getState().redo();
    expect(trafficOf(design)).toEqual([90, 10, "fixed"]);
  });

  it("gives the shares from before back when an added class is undone", () => {
    const design = open();
    const { workload, setWorkload } = design.getState();
    setWorkload(withRequestClassAdded(workload, { id: "d", label: "d", entryNodeId: "client" }));

    design.getState().undo();
    expect(design.getState().workload.requestClasses).toEqual(start.requestClasses);
  });
});

describe("setWorkload keeps each edge's values when the classes change (A70)", () => {
  const splitAt = (writeShare: number) => ({
    ...buildDefaultWorkload("client"),
    requestClasses: readWriteRequestClassesFrom("client", writeShare),
  });

  it("divides a node's rate limit in the same undo step, and undo puts the old keys back", () => {
    const start = chain();
    const design = store({
      ...start,
      nodes: start.nodes.map((node) =>
        node.id === "api" ? { ...node, rateLimitRps: { byRequestClass: { default: 100 } } } : node,
      ),
    });
    const apiLimit = () =>
      design.getState().design.nodes.find((node) => node.id === "api")?.rateLimitRps;

    design.getState().setWorkload(splitAt(0.35));
    expect(apiLimit()).toEqual({ byRequestClass: { read: 65, write: 35 } });

    design.getState().undo();
    expect(apiLimit()).toEqual({ byRequestClass: { default: 100 } });
    expect(design.getState().workload.requestClasses.map((each) => each.id)).toEqual(["default"]);

    design.getState().redo();
    expect(apiLimit()).toEqual({ byRequestClass: { read: 65, write: 35 } });
  });

  it("says settings rather than edge settings when a rate limit changes too", () => {
    const start = chain();
    const design = store({
      ...start,
      nodes: start.nodes.map((node) =>
        node.id === "api" ? { ...node, rateLimitRps: { byRequestClass: { default: 100 } } } : node,
      ),
    });
    const lastLabel = () => design.getState().history.at(-1)?.label;
    const split = splitAt(0.35);

    design.getState().setWorkload(split);
    expect(lastLabel()).toBe("copied the settings of User traffic to Reads and Writes");

    design.getState().setWorkload({
      ...split,
      requestClasses: split.requestClasses.filter((each) => each.id === "read"),
    });
    expect(lastLabel()).toBe("removed Writes from the settings");
    expect(design.getState().design.nodes.find((node) => node.id === "api")?.rateLimitRps).toEqual({
      byRequestClass: { read: 65 },
    });
  });

  it("gives reads and writes the fan-out of the one class, in one undoable batch", () => {
    const design = store({
      ...chain(),
      edges: [
        { ...edge("client-api", "client", "api"), fanout: { byRequestClass: { default: 200 } } },
      ],
    });

    design.getState().setWorkload(splitAt(0.11));

    expect(design.getState().design.edges[0]?.fanout).toEqual({
      byRequestClass: { read: 200, write: 200 },
    });
    expect(design.getState().history.at(-1)?.command).toMatchObject({
      op: "batch",
      label: "copied the edge settings of User traffic to Reads and Writes",
    });

    design.getState().undo();
    expect(design.getState().design.edges[0]?.fanout).toEqual({ byRequestClass: { default: 200 } });
  });

  it("takes the classes back with the fan-out on undo, and puts both back on redo", () => {
    const design = store({
      ...chain(),
      edges: [
        { ...edge("client-api", "client", "api"), fanout: { byRequestClass: { default: 200 } } },
      ],
    });
    const classIds = () => design.getState().workload.requestClasses.map((each) => each.id);

    design.getState().setWorkload(splitAt(0.11));
    design.getState().undo();

    expect(classIds()).toEqual(["default"]);
    expect(design.getState().design.edges[0]?.fanout).toEqual({ byRequestClass: { default: 200 } });

    design.getState().redo();

    expect(classIds()).toEqual(["read", "write"]);
    expect(design.getState().design.edges[0]?.fanout).toEqual({
      byRequestClass: { read: 200, write: 200 },
    });
  });

  it("leaves no key for a class that is gone, when an edit before the split is undone too", () => {
    const design = store({
      ...chain(),
      edges: [
        { ...edge("client-api", "client", "api"), fanout: { byRequestClass: { default: 200 } } },
      ],
    });
    design.getState().dispatch(
      {
        op: "patchEdge",
        edgeId: "client-api",
        patch: { fanout: { byRequestClass: { default: 300 } } },
      },
      "fan-out to 300",
    );
    design.getState().setWorkload(splitAt(0.11));

    design.getState().undo();
    design.getState().undo();

    expect(design.getState().workload.requestClasses.map((each) => each.id)).toEqual(["default"]);
    expect(design.getState().design.edges[0]?.fanout).toEqual({ byRequestClass: { default: 200 } });
  });

  it("keeps the rate and a later mix when it takes a class back out", () => {
    const design = store();
    design.getState().setWorkload(splitAt(0.11));
    const [read, write] = design.getState().workload.requestClasses;
    if (!read || !write) throw new Error("the split should give two classes");
    const batch = { id: "batch", label: "Batch", entryNodeId: "client", traffic: { rps: 50 } };
    design.getState().setWorkload({
      ...design.getState().workload,
      requestClasses: [read, write, batch],
    });
    design.getState().setWorkload({
      ...design.getState().workload,
      rps: 5000,
      requestClasses: [...splitAt(0.3).requestClasses, batch],
    });

    design.getState().undo();

    expect(design.getState().workload.rps).toBe(5000);
    expect(design.getState().workload.requestClasses).toEqual(splitAt(0.3).requestClasses);
  });

  it("takes back a class that no edge names, in one step of its own", () => {
    const design = store({ ...chain(), edges: [] });
    const before = design.getState().workload;
    const batch = { id: "batch", label: "Batch", entryNodeId: "client", traffic: { rps: 50 } };

    design.getState().setWorkload({ ...before, requestClasses: [...before.requestClasses, batch] });

    expect(design.getState().history.at(-1)?.label).toBe("added Batch to the request classes");
    design.getState().undo();
    expect(design.getState().workload.requestClasses).toEqual(before.requestClasses);
  });

  it("writes no command when only the mix moves", () => {
    const design = store();
    design.getState().setWorkload(splitAt(0.11));
    const entries = design.getState().history.length;

    design.getState().setWorkload(splitAt(0.3));

    expect(design.getState().history).toHaveLength(entries);
  });
});

describe("the description of a design", () => {
  it("is written and taken out by a command, and undo gives back what was there", () => {
    const design = store();

    design.getState().dispatch({ op: "setDescription", description: "  What for  " }, "described");
    expect(design.getState().design.meta).toEqual({ description: "What for" });

    design.getState().dispatch({ op: "setDescription", description: " " }, "cleared");
    expect(design.getState().design).not.toHaveProperty("meta");

    design.getState().undo();
    expect(design.getState().design.meta).toEqual({ description: "What for" });
    design.getState().undo();
    expect(design.getState().design).not.toHaveProperty("meta");
  });
});
