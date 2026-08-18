import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createSeedDesign } from "@/design/new-design";
import { type AutosaveDocument, startAutosave } from "@/design/storage/autosave";
import { createDesignStore, type PersistedRow } from "@/design/store";
import { createDefaultWorkload } from "@/simulation/workload";

/**
 * What a save would have assigned: the positions it was handed, stamped.
 *
 * Autosave marks entries persisted from the ROWS a save returns rather than
 * from a tip it computed, since `createdAt` is Postgres's — so a stand-in has
 * to answer in that shape.
 */
const persistedThrough = (document: AutosaveDocument): PersistedRow[] =>
  document.history.map((entry) => ({
    logPosition: entry.logPosition,
    createdAt: "2026-08-12T00:00:00.000Z",
  }));

/**
 * The replacement for `tests/autosave.test.ts` (`docs/MILESTONE-9.md`, Phase
 * 9) — same debounce shape, a fake `save` function standing in for a Server
 * Action instead of `idb-keyval` standing in for the browser. What moved to
 * Postgres is the sink, not the reason this suite exists: the debounce, the
 * "ignore a no-op change" check, and the flush-on-teardown guarantee are
 * exactly the decisions worth pinning, same as before.
 *
 * `restoreDocument` and its own suite have no replacement here — `"design"`
 * scenes never restored from local storage (the server already sends the
 * current row), and `"scenario"` continuity's restore is proved against a
 * real Postgres in `tests/db/designs.db.test.ts`, not fakeable convincingly.
 */

const store = () =>
  createDesignStore(
    createSeedDesign(() => crypto.randomUUID(), "A design"),
    createDefaultWorkload("any"),
  );

const nodeId = (store: ReturnType<typeof createDesignStore>): string => {
  const [first] = store.getState().design.nodes;
  if (!first) throw new Error("the seed design should have a node");
  return first.id;
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("startAutosave", () => {
  it("calls save after the design settles, not on every change", () => {
    const design = store();
    const save = vi.fn<(document: AutosaveDocument) => Promise<PersistedRow[] | null>>((document) =>
      Promise.resolve(persistedThrough(document)),
    );
    const stop = startAutosave(design, save, { debounceMs: 500 });

    design.getState().dispatch({ op: "setReplicas", nodeId: nodeId(design), replicas: 3 }, "up");
    expect(save).not.toHaveBeenCalled();

    vi.advanceTimersByTime(500);
    expect(save).toHaveBeenCalledTimes(1);

    stop();
  });

  it("calls save once for a burst, with the last design", () => {
    // The reason for the debounce at all: a drag is a command per frame, and
    // every one of them would otherwise be a network round trip.
    const design = store();
    const save = vi.fn<(document: AutosaveDocument) => Promise<PersistedRow[] | null>>((document) =>
      Promise.resolve(persistedThrough(document)),
    );
    const stop = startAutosave(design, save, { debounceMs: 500 });
    const target = nodeId(design);

    [2, 3, 4].forEach((replicas) => {
      design.getState().dispatch({ op: "setReplicas", nodeId: target, replicas }, "scaled");
      vi.advanceTimersByTime(100);
    });

    expect(save).not.toHaveBeenCalled();

    vi.advanceTimersByTime(500);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0].design.nodes[0]?.replicas).toBe(4);

    stop();
  });

  it("flushes on teardown instead of dropping the last edit", () => {
    // A teardown is exactly when the pending write is most likely to be the
    // only copy — a closing tab, a navigation away.
    const design = store();
    const save = vi.fn<(document: AutosaveDocument) => Promise<PersistedRow[] | null>>((document) =>
      Promise.resolve(persistedThrough(document)),
    );
    const stop = startAutosave(design, save, { debounceMs: 500 });

    design.getState().dispatch({ op: "setReplicas", nodeId: nodeId(design), replicas: 6 }, "up");
    stop();

    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0].design.nodes[0]?.replicas).toBe(6);
  });

  it("stops calling save once stopped", () => {
    const design = store();
    const save = vi.fn<(document: AutosaveDocument) => Promise<PersistedRow[] | null>>((document) =>
      Promise.resolve(persistedThrough(document)),
    );
    const stop = startAutosave(design, save, { debounceMs: 500 });
    stop();
    save.mockClear();

    design.getState().dispatch({ op: "setReplicas", nodeId: nodeId(design), replicas: 2 }, "up");
    vi.advanceTimersByTime(1000);

    expect(save).not.toHaveBeenCalled();
  });

  it("ignores changes that leave the document alone", () => {
    const design = store();
    const save = vi.fn<(document: AutosaveDocument) => Promise<PersistedRow[] | null>>((document) =>
      Promise.resolve(persistedThrough(document)),
    );
    const stop = startAutosave(design, save, { debounceMs: 500 });

    design.getState().takeDirty();
    vi.advanceTimersByTime(1000);

    expect(save).not.toHaveBeenCalled();
    stop();
  });

  it("calls save with the workload too, not just the design", () => {
    // The hole `autosave.test.ts` once had: `state.design` was the only thing
    // written, so a workload survived exactly as long as the tab did.
    const design = store();
    const save = vi.fn<(document: AutosaveDocument) => Promise<PersistedRow[] | null>>((document) =>
      Promise.resolve(persistedThrough(document)),
    );
    const stop = startAutosave(design, save, { debounceMs: 500 });

    design.getState().setWorkload({
      rps: 5000,
      segments: [
        { id: "read", label: "Reads", source: nodeId(design), rate: { share: 0.8 } },
        { id: "write", label: "Writes", source: nodeId(design), rate: { share: 0.2 } },
      ],
    });
    vi.advanceTimersByTime(500);

    expect(save.mock.calls[0]?.[0].workload.segments).toHaveLength(2);
    stop();
  });

  it("calls save when only the workload changed", () => {
    // `setWorkload` touches nothing else, so a subscription keyed on the
    // design alone never fires for it — the exact shape of the bug above.
    const design = store();
    const save = vi.fn<(document: AutosaveDocument) => Promise<PersistedRow[] | null>>((document) =>
      Promise.resolve(persistedThrough(document)),
    );
    const stop = startAutosave(design, save, { debounceMs: 500 });

    design.getState().setWorkload({ rps: 9000, segments: [] });
    vi.advanceTimersByTime(500);

    expect(save.mock.calls[0]?.[0].workload.rps).toBe(9000);
    stop();
  });
});

/**
 * Whose edit is this? (`docs/MILESTONE-17.md`, step 10.)
 *
 * A document in a room changes for two reasons, and only one of them is this
 * client's. `applyRemotePreview` puts a peer's command on the board without a
 * log entry — that entry belongs to the peer's own save, in the transaction
 * that writes it. A sink that keeps a log can tell the two apart, because only
 * this client's work is ever pending.
 *
 * It could not before: every peer in a room wrote the whole `design` column on
 * every edit, with no tip check and no entry behind it. N−1 redundant full-row
 * writes per edit, and a row that keeps a command the log never got whenever
 * its author's save does not land.
 */
describe("a peer's edit, previewed onto the board", () => {
  const saver = () =>
    vi.fn<(document: AutosaveDocument) => Promise<PersistedRow[] | null>>((document) =>
      Promise.resolve(persistedThrough(document)),
    );

  const peerEdit = (design: ReturnType<typeof store>) => {
    design
      .getState()
      .applyRemotePreview(
        "their-ref",
        { op: "setReplicas", nodeId: nodeId(design), replicas: 8 },
        "theirs",
      );
  };

  it("is not written by a sink that keeps a log", () => {
    const design = store();
    const save = saver();
    const stop = startAutosave(design, save, { debounceMs: 500, onlySaveLocalEdits: true });

    peerEdit(design);
    vi.advanceTimersByTime(500);

    expect(design.getState().design.nodes[0]?.replicas).toBe(8);
    expect(save).not.toHaveBeenCalled();
    stop();
  });

  /**
   * A peer typing steadily must not hold this client's own work back — which is
   * what scheduling a flush and then writing nothing would do.
   */
  it("does not reset the debounce on a flush this client already owes", () => {
    const design = store();
    const save = saver();
    const stop = startAutosave(design, save, { debounceMs: 500, onlySaveLocalEdits: true });

    design.getState().dispatch({ op: "setReplicas", nodeId: nodeId(design), replicas: 3 }, "mine");
    vi.advanceTimersByTime(400);
    peerEdit(design);
    vi.advanceTimersByTime(100);

    expect(save).toHaveBeenCalledOnce();
    stop();
  });

  it("still lets this client's own edit through", () => {
    const design = store();
    const save = saver();
    const stop = startAutosave(design, save, { debounceMs: 500, onlySaveLocalEdits: true });

    peerEdit(design);
    design.getState().dispatch({ op: "setReplicas", nodeId: nodeId(design), replicas: 3 }, "mine");
    vi.advanceTimersByTime(500);

    expect(save.mock.calls[0]?.[0].history.map((entry) => entry.label)).toEqual(["mine"]);
    stop();
  });

  /**
   * A workload change is not a command (invariant 4), so it has no entry to be
   * pending — and it is still this client's, so it still has to be written.
   */
  it("does not stop a workload change, which no log would carry anyway", () => {
    const design = store();
    const save = saver();
    const stop = startAutosave(design, save, { debounceMs: 500, onlySaveLocalEdits: true });

    peerEdit(design);
    design.getState().setWorkload({ rps: 9000, segments: [] });
    vi.advanceTimersByTime(500);

    expect(save.mock.calls[0]?.[0].workload.rps).toBe(9000);
    stop();
  });

  /**
   * The other half of the condition, and the case that needs it: a peer's entry
   * this client never saw live — a resume, or joining between somebody's relay
   * and their save. `confirmRemote` APPLIES that one, so the design and the log
   * both move, and keying on movement alone would bring the redundant write
   * straight back one `persisted` frame later.
   *
   * The previewed case never gets this far: the design is already up to date,
   * so the subscription's first guard returns before any of this is asked.
   */
  it("is not written when it arrives as a position rather than a preview", () => {
    const design = store();
    const save = saver();
    const stop = startAutosave(design, save, { debounceMs: 500, onlySaveLocalEdits: true });

    design.getState().confirmRemote([
      {
        ref: "never-seen",
        command: { op: "setReplicas", nodeId: nodeId(design), replicas: 8 },
        label: "theirs",
        logPosition: 1,
        createdAt: "2026-08-14T00:00:00.000Z",
      },
    ]);
    vi.advanceTimersByTime(500);

    expect(design.getState().design.nodes[0]?.replicas).toBe(8);
    expect(save).not.toHaveBeenCalled();
    stop();
  });

  /**
   * The scenario scratch row keeps no log, so nothing is EVER pending there and
   * the same rule would stop it saving at all. Off by default for that reason.
   */
  it("is written by a sink with no log, which has no way to tell", () => {
    const design = store();
    const save = saver();
    const stop = startAutosave(design, save, { debounceMs: 500 });

    peerEdit(design);
    vi.advanceTimersByTime(500);

    expect(save).toHaveBeenCalledOnce();
    stop();
  });
});

/**
 * What a flush is responsible for beyond the document (`docs/MILESTONE-16.md`).
 * The entries are the record of how the design got here, and the mark is what
 * stops them being sent twice or lost once.
 */
describe("the history a flush carries", () => {
  it("sends the entries the server has not got, with the tip they follow", () => {
    const design = store();
    const save = vi.fn<(document: AutosaveDocument) => Promise<PersistedRow[] | null>>((document) =>
      Promise.resolve(persistedThrough(document)),
    );
    const stop = startAutosave(design, save, { debounceMs: 500 });

    design.getState().dispatch({ op: "setReplicas", nodeId: nodeId(design), replicas: 3 }, "up");
    design.getState().dispatch({ op: "setReplicas", nodeId: nodeId(design), replicas: 4 }, "up");
    vi.advanceTimersByTime(500);

    const sent = save.mock.calls[0]?.[0];
    expect(sent?.history.map((entry) => entry.logPosition)).toEqual([1, 2]);
    expect(sent?.expectedTip).toBe(0);
    stop();
  });

  it("marks them persisted once the save lands, so the next flush is empty", async () => {
    const design = store();
    const save = vi.fn<(document: AutosaveDocument) => Promise<PersistedRow[] | null>>((document) =>
      Promise.resolve(persistedThrough(document)),
    );
    const stop = startAutosave(design, save, { debounceMs: 500 });

    design.getState().dispatch({ op: "setReplicas", nodeId: nodeId(design), replicas: 3 }, "up");
    vi.advanceTimersByTime(500);
    await vi.waitFor(() => {
      expect(design.getState().persistedThrough).toBe(1);
    });

    design.getState().setWorkload({ rps: 9000, segments: [] });
    vi.advanceTimersByTime(500);

    expect(save.mock.calls[1]?.[0].history).toEqual([]);
    expect(save.mock.calls[1]?.[0].expectedTip).toBe(1);
    stop();
  });

  /**
   * The half that must not be optimistic. A refused write has to leave its
   * entries pending, or they are gone from the record while still being in the
   * document — and re-sending is safe, because positions are assigned
   * server-side and the tip check refuses anything that would land twice.
   */
  it("leaves them pending when the save is refused, and re-sends them", async () => {
    const design = store();
    const save = vi
      .fn<(document: AutosaveDocument) => Promise<PersistedRow[] | null>>()
      .mockResolvedValueOnce(null)
      .mockResolvedValue([]);
    const stop = startAutosave(design, save, { debounceMs: 500 });

    design.getState().dispatch({ op: "setReplicas", nodeId: nodeId(design), replicas: 3 }, "up");
    vi.advanceTimersByTime(500);
    await vi.waitFor(() => {
      expect(save).toHaveBeenCalledTimes(1);
    });
    expect(design.getState().persistedThrough).toBe(0);

    design.getState().dispatch({ op: "setReplicas", nodeId: nodeId(design), replicas: 5 }, "up");
    vi.advanceTimersByTime(500);

    expect(save.mock.calls[1]?.[0].history.map((entry) => entry.logPosition)).toEqual([1, 2]);
    stop();
  });
});

describe("work that was already pending when autosave subscribed", () => {
  /**
   * The gap this closes, found by staging a real conflict between two browser
   * tabs.
   *
   * A save refused as stale calls `router.refresh()`. The fresh `scene` object
   * re-runs every effect that depends on it, and React runs ALL cleanups before
   * ANY effect — so the autosave teardown happens first, the rebase applies its
   * replayed commands second with nothing listening, and the new subscription
   * arrives third having missed the change. The replayed work then sat client
   * side until the next edit produced something the live subscription could
   * see.
   *
   * A subscription cannot see the past, so the fix is to ask once on the way
   * in.
   */
  it("flushes it rather than waiting for the next change", async () => {
    const design = store();
    // Edited BEFORE autosave starts, which is the whole point: this stands in
    // for a rebase applying its replayed commands during the teardown window.
    design
      .getState()
      .dispatch({ op: "setReplicas", nodeId: nodeId(design), replicas: 4 }, "scaled");

    const save = vi.fn<(document: AutosaveDocument) => Promise<PersistedRow[] | null>>((document) =>
      Promise.resolve(persistedThrough(document)),
    );
    const stop = startAutosave(design, save, { debounceMs: 500 });

    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);

    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0].history.map((entry) => entry.label)).toEqual(["scaled"]);

    stop();
  });

  /** A store with nothing outstanding must not write on the way in. */
  it("stays quiet when there is nothing outstanding", async () => {
    const design = store();
    const save = vi.fn<(document: AutosaveDocument) => Promise<PersistedRow[] | null>>((document) =>
      Promise.resolve(persistedThrough(document)),
    );
    const stop = startAutosave(design, save, { debounceMs: 500 });

    await vi.advanceTimersByTimeAsync(500);
    expect(save).not.toHaveBeenCalled();

    stop();
  });
});
