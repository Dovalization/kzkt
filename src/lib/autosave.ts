import { del, get, set } from "idb-keyval";

import { findIntegrityProblems } from "@/engine/scene-integrity";
import { Scene } from "@/engine/schema";

import type { ComponentDef } from "@/engine/schema";
import type { SceneStore } from "@/store/scene-store";

/**
 * Local-first persistence.
 *
 * Unconditional, with no auth check anywhere on this path. This is the save
 * that has to work signed out, offline, and in a fresh clone with no OAuth app
 * registered — the cloud is the enhancement, and building it the other way
 * round is how "local-first" quietly becomes "local fallback".
 */

const DRAFT_SLOT = "sdc:scene";

/**
 * One slot per document, not one slot for "the scene".
 *
 * They shared a key until the browser caught it: opening a cloud design wrote
 * over the anonymous draft, and going back to `/` then showed the cloud design
 * *as* your draft. Two documents, one key, and the second one silently ate the
 * first — which is the failure the two paths were meant to be distinct to
 * avoid, so a green build and a passing suite proved nothing here.
 */
export function sceneSlot(designId?: string): string {
  return designId ? `sdc:design:${designId}` : DRAFT_SLOT;
}

/**
 * Where a stored scene goes when it cannot be opened. Refusing to load is
 * right; deleting someone's work because the registry moved underneath it is
 * not, and the two are easy to conflate.
 */
const quarantineSlot = (slot: string) => `${slot}:rejected`;

const DEBOUNCE_MS = 500;

export interface AutosaveOptions {
  debounceMs?: number;
}

/**
 * Persist the store's scene, debounced, and return a function that stops.
 *
 * Subscribed to the store directly rather than through a component. The
 * renderer already subscribes outside React so drags stay at 60Hz, and routing
 * a background write through a render pass would couple persistence to
 * something it has nothing to do with.
 *
 * Stopping flushes rather than cancelling. The pending write is the last 500ms
 * of someone's work, and a teardown is exactly when it is most likely to be
 * the only copy.
 */
export function startAutosave(
  store: SceneStore,
  slot: string,
  options: AutosaveOptions = {},
): () => void {
  const debounceMs = options.debounceMs ?? DEBOUNCE_MS;

  // The one piece of mutable state here, isolated behind a const-owned object.
  const pending: { timer: ReturnType<typeof setTimeout> | null; scene: Scene | null } = {
    timer: null,
    scene: null,
  };

  const flush = () => {
    if (pending.timer !== null) clearTimeout(pending.timer);
    pending.timer = null;

    const scene = pending.scene;
    pending.scene = null;
    if (!scene) return;

    void set(slot, scene);
  };

  const unsubscribe = store.subscribe((state, previous) => {
    // Undo, redo and dispatch all replace the scene object, and nothing else in
    // the store is persisted — so identity is the whole test.
    if (state.scene === previous.scene) return;

    pending.scene = state.scene;
    if (pending.timer !== null) clearTimeout(pending.timer);
    pending.timer = setTimeout(flush, debounceMs);
  });

  return () => {
    flush();
    unsubscribe();
  };
}

const quarantine = async (slot: string, stored: unknown, reason: string): Promise<null> => {
  const rejected = quarantineSlot(slot);
  console.warn(`Refused the scene in \`${slot}\` and moved it to \`${rejected}\` — ${reason}`);
  await set(rejected, stored);
  await del(slot);
  return null;
};

/**
 * The scene last stored in this slot, or null.
 *
 * What comes back is untrusted: an older schema, a half-written record, or a
 * design naming a component the registry has since dropped. So it is parsed and
 * checked on the way out, the same way `lib/designs.ts` treats a database row —
 * nothing about storage guarantees what was put in is still valid.
 */
export async function restoreScene(
  slot: string,
  components: ReadonlyMap<string, ComponentDef>,
): Promise<Scene | null> {
  const stored = await get(slot);
  // `=== undefined` and not `!stored`, which is the one place in this file the
  // distinction bites: a stored `null` or `0` is a corrupt record, not an empty
  // slot, and it has to reach the parse below so it gets quarantined rather
  // than silently read as "nothing saved yet".
  if (stored === undefined) return null;

  const parsed = Scene.safeParse(stored);
  if (!parsed.success) return quarantine(slot, stored, "it no longer matches the scene schema");

  const problems = findIntegrityProblems(parsed.data, components);
  if (problems.length > 0) {
    const detail = problems.map((problem) => `${problem.subject}: ${problem.detail}`).join("; ");
    return quarantine(slot, stored, detail);
  }

  return parsed.data;
}
