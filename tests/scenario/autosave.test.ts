import { createSeedDesign } from "kzkt/design/new-design";
import { createDesignStore } from "kzkt/design/store";
import { createDefaultWorkload } from "kzkt/simulation/workload";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type AutosaveDocument, startAutosave } from "@/scenario/storage/autosave";

/**
 * When an attempt is written, as opposed to where.
 *
 * **The sink has changed twice and this suite has not**, which is the point of
 * it: `idb-keyval` first, then a Server Action against Postgres, and now a file
 * in IndexedDB. The debounce, the "ignore a no-op change" check and the
 * flush-on-teardown guarantee are the decisions worth pinning, and none of them
 * was ever about where the bytes went.
 *
 * Three suites went with Phase 35 rather than moving here — the pending log a
 * flush carried, the work outstanding at subscribe time, and the floor between
 * two writes. All three were about a named design in Postgres. An attempt keeps
 * no log, so the sink that is left needs none of them. `docs/MILESTONE-35.md`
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
    const save = vi.fn<(document: AutosaveDocument) => Promise<void>>(() => Promise.resolve());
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
    const save = vi.fn<(document: AutosaveDocument) => Promise<void>>(() => Promise.resolve());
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
    const save = vi.fn<(document: AutosaveDocument) => Promise<void>>(() => Promise.resolve());
    const stop = startAutosave(design, save, { debounceMs: 500 });

    design.getState().dispatch({ op: "setReplicas", nodeId: nodeId(design), replicas: 6 }, "up");
    stop();

    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0].design.nodes[0]?.replicas).toBe(6);
  });

  it("stops calling save once stopped", () => {
    const design = store();
    const save = vi.fn<(document: AutosaveDocument) => Promise<void>>(() => Promise.resolve());
    const stop = startAutosave(design, save, { debounceMs: 500 });
    stop();
    save.mockClear();

    design.getState().dispatch({ op: "setReplicas", nodeId: nodeId(design), replicas: 2 }, "up");
    vi.advanceTimersByTime(1000);

    expect(save).not.toHaveBeenCalled();
  });

  it("ignores changes that leave the document alone", () => {
    const design = store();
    const save = vi.fn<(document: AutosaveDocument) => Promise<void>>(() => Promise.resolve());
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
    const save = vi.fn<(document: AutosaveDocument) => Promise<void>>(() => Promise.resolve());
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
    const save = vi.fn<(document: AutosaveDocument) => Promise<void>>(() => Promise.resolve());
    const stop = startAutosave(design, save, { debounceMs: 500 });

    design.getState().setWorkload({ rps: 9000, segments: [] });
    vi.advanceTimersByTime(500);

    expect(save.mock.calls[0]?.[0].workload.rps).toBe(9000);
    stop();
  });
});

/**
 * What a flush is responsible for beyond the document (`docs/MILESTONE-16.md`).
 * The entries are the record of how the design got here, and the mark is what
 * stops them being sent twice or lost once.
 */
