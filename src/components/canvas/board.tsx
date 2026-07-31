import { useEffect, useRef } from "react";

import { type ScreenRect, screenRectFrom } from "@/engine/picking";
import { attachViewportControls } from "@/interaction/viewport-controls";
import { createScene, type Scene as SceneView } from "@/render/scene";

import { useInteractionStore } from "./interaction-provider";
import { useSceneStore } from "./scene-provider";

import type { Gesture } from "@/store/interaction-store";

/**
 * The Pixi boundary. Everything below this file touches `window`, `Application`
 * and `requestAnimationFrame`, so this module must never be evaluated on the
 * server — `workspace.tsx` imports it dynamically with `ssr: false`.
 *
 * The host element and the scene lifecycle live together on purpose: the div
 * and the `Application` that owns it have the same lifetime, and splitting them
 * across two components is part of what made the teardown race hard to see.
 *
 * It is also the seam between the stores and the renderer, and the direction is
 * the point. The renderer is told what to draw and never reads a store, which
 * is what keeps `render/` drivable from a fixture and the document drivable
 * with no canvas at all.
 */

const marqueeRect = (gesture: Gesture): ScreenRect | undefined =>
  gesture.kind === "marquee" ? screenRectFrom(gesture.fromScreen, gesture.toScreen) : undefined;

export function Board() {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneStore = useSceneStore();
  const interaction = useInteractionStore();

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    // Strict mode runs this effect twice and `createScene` is async, so the
    // first run's promise can resolve *after* the second has taken over. Without
    // this flag it parks its already-destroyed scene in the ref, and the next
    // resize calls into a torn-down Application.
    const active = { current: true };
    const view = { current: null as SceneView | null };

    const pending = createScene(host).then((created) => {
      if (!active.current) return created;

      view.current = created;

      // Push what the stores already hold, then follow them. Subscriptions fire
      // only on change, so a canvas created after the last edit would otherwise
      // draw an empty board until something happened to move.
      const { camera, selection, gesture } = interaction.getState();
      created.setScene(sceneStore.getState().scene);
      created.setCamera(camera);
      created.setSelection(selection);
      created.setMarquee(marqueeRect(gesture));

      return created;
    });

    const unsubscribeScene = sceneStore.subscribe((state, previous) => {
      if (state.scene === previous.scene) return;
      view.current?.setScene(state.scene);
    });

    const unsubscribeInteraction = interaction.subscribe((state, previous) => {
      if (state.camera !== previous.camera) view.current?.setCamera(state.camera);
      if (state.selection !== previous.selection) view.current?.setSelection(state.selection);
      if (state.gesture !== previous.gesture) view.current?.setMarquee(marqueeRect(state.gesture));
    });

    const detachControls = attachViewportControls({ host, interaction, scene: sceneStore });

    const onResize = () => view.current?.resize();
    window.addEventListener("resize", onResize);

    return () => {
      active.current = false;
      detachControls();
      unsubscribeScene();
      unsubscribeInteraction();
      window.removeEventListener("resize", onResize);
      void pending.then((created) => created.destroy());
      view.current = null;
    };
  }, [sceneStore, interaction]);

  return <div className="board" ref={hostRef} />;
}
