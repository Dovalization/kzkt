import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createSeedScene } from "@/engine/new-scene";
import { createDefaultWorkload } from "@/engine/workload";
import { documentSlot, restoreDocument, startAutosave } from "@/lib/autosave";
import { loadComponentRegistry } from "@/lib/registry";
import { createSceneStore } from "@/store/scene-store";

import type { Scene, WorkloadSpec } from "@/engine/schema";
import type { CanvasMode } from "@/lib/canvas-mode";

/**
 * IndexedDB in memory. Mocking the storage rather than the module under test
 * keeps the debounce, the parse and the quarantine all real — those are the
 * parts with decisions in them, and a mock of `startAutosave` would test none.
 */
const stored = new Map<string, unknown>();

vi.mock("idb-keyval", () => ({
  get: (key: string) => Promise.resolve(stored.get(key)),
  set: (key: string, value: unknown) => {
    stored.set(key, value);
    return Promise.resolve();
  },
  del: (key: string) => {
    stored.delete(key);
    return Promise.resolve();
  },
}));

const REGISTRY = loadComponentRegistry();
const SCENE_KEY = "sdc:scene";
const QUARANTINE_KEY = "sdc:scene:rejected";

const DRAFT: CanvasMode = { mode: "draft" };

/** Only the id reaches `documentSlot`; the scene is what the type needs, not what it reads. */
const design = (id: string): CanvasMode => ({
  mode: "design",
  design: { id, scene: createSeedScene(() => crypto.randomUUID()) },
});

const scenario = (scenarioId: string): CanvasMode => ({ mode: "scenario", scenarioId });

const store = () =>
  createSceneStore(
    createSeedScene(() => crypto.randomUUID(), "Draft"),
    createDefaultWorkload("any"),
  );

beforeEach(() => {
  stored.clear();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("startAutosave", () => {
  it("writes after the scene settles", () => {
    const scene = store();
    const stop = startAutosave(scene, SCENE_KEY, { debounceMs: 500 });

    scene.getState().dispatch({ op: "setReplicas", nodeId: nodeId(scene), replicas: 3 }, "scaled");
    expect(stored.has(SCENE_KEY)).toBe(false);

    vi.advanceTimersByTime(500);
    expect(stored.has(SCENE_KEY)).toBe(true);

    stop();
  });

  it("writes once for a burst, with the last scene", () => {
    // The reason for the debounce at all: a drag is a command per frame, and
    // every one of them would otherwise be an IndexedDB transaction.
    const scene = store();
    const stop = startAutosave(scene, SCENE_KEY, { debounceMs: 500 });
    const target = nodeId(scene);

    [2, 3, 4].forEach((replicas) => {
      scene.getState().dispatch({ op: "setReplicas", nodeId: target, replicas }, "scaled");
      vi.advanceTimersByTime(100);
    });

    expect(stored.has(SCENE_KEY)).toBe(false);

    vi.advanceTimersByTime(500);
    expect(sceneIn(SCENE_KEY).nodes[0]?.replicas).toBe(4);

    stop();
  });

  it("flushes on teardown instead of dropping the last edit", () => {
    // A teardown is exactly when the pending write is most likely to be the
    // only copy — a closing tab, a navigation away.
    const scene = store();
    const stop = startAutosave(scene, SCENE_KEY, { debounceMs: 500 });

    scene.getState().dispatch({ op: "setReplicas", nodeId: nodeId(scene), replicas: 6 }, "scaled");
    stop();

    expect(sceneIn(SCENE_KEY).nodes[0]?.replicas).toBe(6);
  });

  it("stops writing once stopped", () => {
    const scene = store();
    const stop = startAutosave(scene, SCENE_KEY, { debounceMs: 500 });
    stop();
    stored.clear();

    scene.getState().dispatch({ op: "setReplicas", nodeId: nodeId(scene), replicas: 2 }, "scaled");
    vi.advanceTimersByTime(1000);

    expect(stored.has(SCENE_KEY)).toBe(false);
  });

  it("ignores changes that leave the document alone", () => {
    const scene = store();
    const stop = startAutosave(scene, SCENE_KEY, { debounceMs: 500 });

    scene.getState().takeDirty();
    vi.advanceTimersByTime(1000);

    expect(stored.has(SCENE_KEY)).toBe(false);
    stop();
  });

  it("persists the workload, not just the scene", () => {
    // The hole this suite had: `state.scene` was the only thing written, so a
    // workload survived exactly as long as the tab did. Invisible while nothing
    // could change it, and lost work as soon as a class became authorable.
    const scene = store();
    const stop = startAutosave(scene, SCENE_KEY, { debounceMs: 500 });

    scene.getState().setWorkload({
      rps: 5000,
      classes: [
        { id: "read", label: "Reads", source: nodeId(scene), rate: { share: 0.8 } },
        { id: "write", label: "Writes", source: nodeId(scene), rate: { share: 0.2 } },
      ],
    });
    vi.advanceTimersByTime(500);

    expect(documentIn(SCENE_KEY).workload?.classes).toHaveLength(2);
    stop();
  });

  it("writes when only the workload changed", () => {
    // `setWorkload` touches nothing else, so a subscription keyed on the scene
    // alone never fires for it — the exact shape of the bug above.
    const scene = store();
    const stop = startAutosave(scene, SCENE_KEY, { debounceMs: 500 });

    scene.getState().setWorkload({ rps: 9000, classes: [] });
    vi.advanceTimersByTime(500);

    expect(documentIn(SCENE_KEY).workload?.rps).toBe(9000);
    stop();
  });
});

describe("restoreDocument", () => {
  it("returns nothing when there is nothing stored", async () => {
    await expect(restoreDocument(SCENE_KEY, REGISTRY)).resolves.toBeNull();
  });

  it("returns the document from the last session", async () => {
    const workload = createDefaultWorkload("any");
    stored.set(SCENE_KEY, {
      scene: createSeedScene(() => crypto.randomUUID(), "Yesterday"),
      workload,
    });

    await expect(restoreDocument(SCENE_KEY, REGISTRY)).resolves.toMatchObject({
      scene: { title: "Yesterday" },
      workload,
    });
  });

  it("reads a slot written before the workload was stored", async () => {
    // A bare scene at the root, which is what every slot on disk holds today.
    // The two shapes are told apart by their own contents rather than by a
    // version field, so this has to keep working without one.
    stored.set(
      SCENE_KEY,
      createSeedScene(() => crypto.randomUUID(), "From the old format"),
    );

    const restored = await restoreDocument(SCENE_KEY, REGISTRY);

    expect(restored?.scene.title).toBe("From the old format");
    expect(restored?.workload).toBeUndefined();
  });

  it("refuses a payload that is no longer a scene, and keeps it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    stored.set(SCENE_KEY, { scene: { schema: "sdc/scene@1", nodes: "not an array" } });

    await expect(restoreDocument(SCENE_KEY, REGISTRY)).resolves.toBeNull();

    expect(stored.has(SCENE_KEY)).toBe(false);
    expect(stored.has(QUARANTINE_KEY)).toBe(true);
    expect(warn).toHaveBeenCalled();
  });

  it("refuses a document whose workload is not a workload", async () => {
    // The half of the record that had no parse until it had somewhere to live.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    stored.set(SCENE_KEY, {
      scene: createSeedScene(() => crypto.randomUUID(), "Fine"),
      workload: { rps: 2000, classes: "not an array" },
    });

    await expect(restoreDocument(SCENE_KEY, REGISTRY)).resolves.toBeNull();

    expect(stored.has(QUARANTINE_KEY)).toBe(true);
    expect(warn).toHaveBeenCalled();
  });

  it("refuses a scene naming a component the registry has dropped", async () => {
    // Structurally perfect and unopenable — the case Zod cannot catch, and the
    // reason `findIntegrityProblems` runs here too.
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const seed = createSeedScene(() => crypto.randomUUID(), "Stale");
    stored.set(SCENE_KEY, {
      scene: {
        ...seed,
        nodes: seed.nodes.map((node) => ({ ...node, component: "compute.retired" })),
      } satisfies Scene,
    });

    await expect(restoreDocument(SCENE_KEY, REGISTRY)).resolves.toBeNull();

    expect(stored.get(QUARANTINE_KEY)).toMatchObject({ scene: { title: "Stale" } });
  });
});

describe("documentSlot", () => {
  it("gives the draft, each design and each scenario a slot of its own", () => {
    expect(documentSlot(DRAFT)).toBe("sdc:scene");
    expect(documentSlot(design("abc"))).toBe("sdc:design:abc");
    expect(documentSlot(design("abc"))).not.toBe(documentSlot(design("def")));

    // A scenario is neither the draft nor a saved design, so it namespaces
    // apart from both — leaving a problem and coming back has to find the work
    // where you left it, without that work being what `/draft` shows.
    expect(documentSlot(scenario("feed.read-path"))).toBe("sdc:scenario:feed.read-path");
    expect(documentSlot(scenario("feed.read-path"))).not.toBe(documentSlot(DRAFT));
  });

  it("does not let a design write over the local draft", () => {
    // The bug this suite missed and the browser caught. Both documents wrote to
    // one key, so opening a cloud design silently replaced an unsaved anonymous
    // draft — and then `/` showed the design *as* the draft. Everything was
    // green, because nothing here had ever run two documents at once.
    const draft = createSceneStore(
      createSeedScene(() => crypto.randomUUID(), "My draft"),
      createDefaultWorkload("any"),
    );
    const stopDraft = startAutosave(draft, documentSlot(DRAFT), { debounceMs: 500 });
    draft.getState().dispatch({ op: "setReplicas", nodeId: nodeId(draft), replicas: 2 }, "scaled");
    stopDraft();

    const opened = createSceneStore(
      createSeedScene(() => crypto.randomUUID(), "Cloud design"),
      createDefaultWorkload("any"),
    );
    const stopOpened = startAutosave(opened, documentSlot(design("abc")), { debounceMs: 500 });
    opened
      .getState()
      .dispatch({ op: "setReplicas", nodeId: nodeId(opened), replicas: 7 }, "scaled");
    stopOpened();

    expect(sceneIn(documentSlot(DRAFT)).title).toBe("My draft");
    expect(sceneIn(documentSlot(design("abc"))).title).toBe("Cloud design");
  });

  it("quarantines into the slot's own bin, not a shared one", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    stored.set(documentSlot(design("abc")), {
      scene: { schema: "sdc/scene@1", nodes: "not an array" },
    });
    stored.set(documentSlot(DRAFT), {
      scene: createSeedScene(() => crypto.randomUUID(), "Untouched draft"),
    });

    await expect(restoreDocument(documentSlot(design("abc")), REGISTRY)).resolves.toBeNull();

    expect(stored.has("sdc:design:abc:rejected")).toBe(true);
    expect(sceneIn(documentSlot(DRAFT)).title).toBe("Untouched draft");
  });
});

function nodeId(scene: ReturnType<typeof store>): string {
  const [first] = scene.getState().scene.nodes;
  if (!first) throw new Error("the seed scene should have a node");
  return first.id;
}

function sceneIn(key: string): Scene {
  return documentIn(key).scene;
}

function documentIn(key: string): { scene: Scene; workload?: WorkloadSpec } {
  const value = stored.get(key);
  if (value === undefined) throw new Error(`nothing stored at ${key}`);
  return value as { scene: Scene; workload?: WorkloadSpec };
}
