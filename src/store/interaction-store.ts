import { createStore, type StoreApi } from "zustand/vanilla";

import { type Camera, DEFAULT_CAMERA, type Point } from "@/engine/projection";

/**
 * Everything about how you are looking at the document, and nothing that is the
 * document.
 *
 * Camera and selection never go through `Command` and never reach the scene.
 * Panning is not an edit — undo has no business walking the viewport backwards
 * — and it is also what keeps the content hash meaning what it says: two people
 * looking at one design from different angles are looking at one design.
 */

/**
 * A drag in progress, as a union rather than a bag of nullable fields.
 *
 * `panStart: Point | null` alongside `marqueeFrom: Point | null` admits states
 * that cannot happen — both set at once, one set without the other — and every
 * reader then has to check for them. This shape has exactly the states a
 * pointer can be in, and grows a `move` arm in step 3b without touching any of
 * the existing ones.
 */
export type Gesture =
  | { kind: "idle" }
  | { kind: "pan"; lastScreen: Point }
  /**
   * Dragging a node. `lastWorld` rather than `lastScreen`, because the whole
   * point is that the node follows the ground under the cursor — the same
   * reason `panCamera` is written as a world constraint.
   */
  | { kind: "move"; nodeId: string; lastWorld: Point; moved: boolean; coalesceKey: string }
  /**
   * Pulling an edge out of an output port. Held until release, which is what
   * decides whether it becomes a connection or an insertion.
   */
  | { kind: "connect"; fromNode: string; fromPort: string; toScreen: Point }
  | {
      kind: "marquee";
      fromScreen: Point;
      toScreen: Point;
      /**
       * The selection when the drag began. Held so shift-drag adds instead of
       * replacing, and so nothing is committed until the pointer comes up — a
       * marquee you drag and then abandon leaves the selection alone.
       */
      base: ReadonlySet<string>;
    };

export interface InteractionState {
  camera: Camera;
  selection: ReadonlySet<string>;
  gesture: Gesture;

  setCamera: (camera: Camera) => void;
  setSelection: (ids: Iterable<string>) => void;
  setGesture: (gesture: Gesture) => void;
}

export type InteractionStore = StoreApi<InteractionState>;

export function createInteractionStore(camera: Camera = DEFAULT_CAMERA): InteractionStore {
  return createStore<InteractionState>()((set) => ({
    camera,
    selection: new Set<string>(),
    gesture: { kind: "idle" },

    setCamera: (next) => set({ camera: next }),
    setSelection: (ids) => set({ selection: new Set(ids) }),
    setGesture: (next) => set({ gesture: next }),
  }));
}

/** Shift-click semantics, kept here so the controls do not reimplement it. */
export const toggled = (selection: ReadonlySet<string>, id: string): string[] => {
  const next = new Set(selection);
  if (!next.delete(id)) next.add(id);
  return [...next];
};
