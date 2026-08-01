import { useCallback, useEffect, useRef, useState } from "react";

import { resolvePositions } from "@/engine/layout";
import { portAnchors } from "@/engine/node-geometry";
import { type ScreenRect, screenRectFrom } from "@/engine/picking";
import { attachViewportControls, type InsertionRequest } from "@/interaction/viewport-controls";
import { loadComponentRegistry } from "@/lib/registry";
import { createScene, type PendingConnection, type Scene as SceneView } from "@/render/scene";

import { InsertionMenu } from "./insertion-menu";
import { useInteractionStore } from "./interaction-provider";
import { useSceneStore } from "./scene-provider";
import { useSolution } from "./solution-provider";

import type { ComponentDef } from "@/engine/schema";
import type { Gesture } from "@/store/interaction-store";
import type { SceneStore } from "@/store/scene-store";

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

const REGISTRY = loadComponentRegistry();
const COMPONENTS = [...REGISTRY.values()];

const marqueeRect = (gesture: Gesture): ScreenRect | undefined =>
  gesture.kind === "marquee" ? screenRectFrom(gesture.fromScreen, gesture.toScreen) : undefined;

/** The rubber band starts at the port it was pulled from, not the node's centre. */
const pendingFor = (gesture: Gesture, scene: SceneStore): PendingConnection | undefined => {
  if (gesture.kind !== "connect") return undefined;

  const document_ = scene.getState().scene;
  const node = document_.nodes.find((each) => each.id === gesture.fromNode);
  const position = resolvePositions(document_).get(gesture.fromNode);
  const component = node ? REGISTRY.get(node.component) : undefined;
  if (!position || !component) return undefined;

  const anchor = portAnchors(position, component).find(
    (each) => each.side === "out" && each.key === gesture.fromPort,
  );

  return { fromWorld: anchor?.point ?? position, toScreen: gesture.toScreen };
};

export function Board() {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneStore = useSceneStore();
  const interaction = useInteractionStore();
  const [insertion, setInsertion] = useState<InsertionRequest | undefined>(undefined);
  const solution = useSolution();

  /**
   * The live scene handle, and the latest solution for the creation path to
   * pick up.
   *
   * `createScene` is async, so the effect below cannot close over a solution
   * that may have changed by the time it resolves — and the effect must not
   * depend on the solution either, or every traffic change would tear the
   * canvas down and build a new one.
   */
  const viewRef = useRef<SceneView | null>(null);
  const solutionRef = useRef(solution);

  useEffect(() => {
    solutionRef.current = solution;
    viewRef.current?.setSolution(solution);
  }, [solution]);

  // Stable, or the effect below tears the canvas down on every render.
  const onInsertRequested = useCallback((request: InsertionRequest) => {
    setInsertion(request);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    // Strict mode runs this effect twice and `createScene` is async, so the
    // first run's promise can resolve *after* the second has taken over. Without
    // this flag it parks its already-destroyed scene in the ref, and the next
    // resize calls into a torn-down Application.
    const active = { current: true };
    const view = viewRef;

    const pending = createScene(host).then((created) => {
      if (!active.current) return created;

      view.current = created;

      // Push what the stores already hold, then follow them. Subscriptions fire
      // only on change, so a canvas created after the last edit would otherwise
      // draw an empty board until something happened to move.
      const { camera, selection, gesture, speedFactor } = interaction.getState();
      created.setComponents(REGISTRY);
      created.setScene(sceneStore.getState().scene);
      created.setSolution(solutionRef.current);
      created.setCamera(camera);
      created.setSelection(selection.nodes);
      created.setSelectedEdges(selection.edges);
      created.setMarquee(marqueeRect(gesture));
      created.setPending(pendingFor(gesture, sceneStore));
      created.setSpeed(speedFactor);
      // Read lazily rather than pushed on change: the loop asks once per frame,
      // so a predicate over the store cannot fall out of step with it the way a
      // cached flag could.
      created.setAnimationPredicate(() => interaction.getState().isRunning);

      return created;
    });

    const unsubscribeScene = sceneStore.subscribe((state, previous) => {
      if (state.scene === previous.scene) return;
      view.current?.setScene(state.scene);
    });

    const unsubscribeInteraction = interaction.subscribe((state, previous) => {
      if (state.camera !== previous.camera) view.current?.setCamera(state.camera);
      if (state.selection !== previous.selection) {
        view.current?.setSelection(state.selection.nodes);
        view.current?.setSelectedEdges(state.selection.edges);
      }
      if (state.speedFactor !== previous.speedFactor) view.current?.setSpeed(state.speedFactor);
      // The predicate reads this itself, but only when a frame is already being
      // drawn — and once paused, no frame is. Kicking one restarts the loop.
      if (state.isRunning !== previous.isRunning) view.current?.requestRender();
      if (state.gesture === previous.gesture) return;

      view.current?.setMarquee(marqueeRect(state.gesture));
      view.current?.setPending(pendingFor(state.gesture, sceneStore));
    });

    const detachControls = attachViewportControls({
      host,
      interaction,
      scene: sceneStore,
      components: REGISTRY,
      onInsertRequested,
    });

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
  }, [sceneStore, interaction, onInsertRequested]);

  const insertComponent = (component: ComponentDef, request: InsertionRequest) => {
    const nodeId = crypto.randomUUID();
    const inbound = component.ports.in?.[0]?.key;

    // One batch, so the node and the edge that justified it undo together. Half
    // an insertion is not a state anyone asked for.
    sceneStore.getState().dispatch(
      {
        op: "batch",
        label: `added ${component.name}`,
        commands: [
          {
            op: "addNode",
            node: { id: nodeId, component: component.id, replicas: 1 },
            layout: { x: request.atWorld.x, y: request.atWorld.y },
          },
          {
            op: "addEdge",
            edge: {
              id: crypto.randomUUID(),
              from: { node: request.fromNode, port: request.fromPort },
              to: { node: nodeId, ...(inbound ? { port: inbound } : {}) },
              mode: "sync",
              fanout: 1,
            },
          },
        ],
      },
      `added ${component.name}`,
    );

    setInsertion(undefined);
  };

  const acceptsFor = (request: InsertionRequest) => {
    const node = sceneStore.getState().scene.nodes.find((each) => each.id === request.fromNode);
    const component = node ? REGISTRY.get(node.component) : undefined;
    return component?.ports.out?.find((port) => port.key === request.fromPort)?.accepts;
  };

  const dismiss = () => {
    setInsertion(undefined);
  };

  return (
    <div className="board" ref={hostRef}>
      {insertion && (
        <InsertionMenu
          components={COMPONENTS}
          accepts={acceptsFor(insertion)}
          at={insertion.atScreen}
          onChoose={(component) => {
            insertComponent(component, insertion);
          }}
          onDismiss={dismiss}
        />
      )}
    </div>
  );
}
