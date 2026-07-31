import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createSeedScene } from "@/engine/new-scene";
import { restoreScene, startAutosave } from "@/lib/autosave";
import { loadComponentRegistry } from "@/lib/registry";
import { createSceneStore } from "@/store/scene-store";

import type { Scene } from "@/engine/schema";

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

const store = () => createSceneStore(createSeedScene("Draft"));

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
    const stop = startAutosave(scene, { debounceMs: 500 });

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
    const stop = startAutosave(scene, { debounceMs: 500 });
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
    const stop = startAutosave(scene, { debounceMs: 500 });

    scene.getState().dispatch({ op: "setReplicas", nodeId: nodeId(scene), replicas: 6 }, "scaled");
    stop();

    expect(sceneIn(SCENE_KEY).nodes[0]?.replicas).toBe(6);
  });

  it("stops writing once stopped", () => {
    const scene = store();
    const stop = startAutosave(scene, { debounceMs: 500 });
    stop();
    stored.clear();

    scene.getState().dispatch({ op: "setReplicas", nodeId: nodeId(scene), replicas: 2 }, "scaled");
    vi.advanceTimersByTime(1000);

    expect(stored.has(SCENE_KEY)).toBe(false);
  });

  it("ignores changes that leave the scene alone", () => {
    const scene = store();
    const stop = startAutosave(scene, { debounceMs: 500 });

    scene.getState().takeDirty();
    vi.advanceTimersByTime(1000);

    expect(stored.has(SCENE_KEY)).toBe(false);
    stop();
  });
});

describe("restoreScene", () => {
  it("returns nothing when there is nothing stored", async () => {
    await expect(restoreScene(REGISTRY)).resolves.toBeNull();
  });

  it("returns the scene from the last session", async () => {
    stored.set(SCENE_KEY, createSeedScene("Yesterday"));

    await expect(restoreScene(REGISTRY)).resolves.toMatchObject({ title: "Yesterday" });
  });

  it("refuses a payload that is no longer a scene, and keeps it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    stored.set(SCENE_KEY, { schema: "sdc/scene@1", nodes: "not an array" });

    await expect(restoreScene(REGISTRY)).resolves.toBeNull();

    expect(stored.has(SCENE_KEY)).toBe(false);
    expect(stored.has(QUARANTINE_KEY)).toBe(true);
    expect(warn).toHaveBeenCalled();
  });

  it("refuses a scene naming a component the registry has dropped", async () => {
    // Structurally perfect and unopenable — the case Zod cannot catch, and the
    // reason `findIntegrityProblems` runs here too.
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const seed = createSeedScene("Stale");
    stored.set(SCENE_KEY, {
      ...seed,
      nodes: seed.nodes.map((node) => ({ ...node, component: "compute.retired" })),
    } satisfies Scene);

    await expect(restoreScene(REGISTRY)).resolves.toBeNull();

    expect(stored.get(QUARANTINE_KEY)).toMatchObject({ title: "Stale" });
  });
});

function nodeId(scene: ReturnType<typeof store>): string {
  const [first] = scene.getState().scene.nodes;
  if (!first) throw new Error("the seed scene should have a node");
  return first.id;
}

function sceneIn(key: string): Scene {
  const value = stored.get(key);
  if (value === undefined) throw new Error(`nothing stored at ${key}`);
  return value as Scene;
}
