"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { nodeById } from "kzkt/design/lookup";
import { criticalPathEdges } from "kzkt/simulation/critical-path";
import { worstFindingBySubject } from "kzkt/simulation/rules/findings-pipeline";
import { toSourceNodeIds, toWriteSegmentIds } from "kzkt/simulation/workload";

import { fitCamera } from "@/board/camera";
import { candidateAnchors } from "@/board/edge-anchors";
import { edgeMarkList } from "@/board/edge-marks";
import { attachKeyboardControls } from "@/board/interaction/keyboard-controls";
import {
  attachViewportControls,
  type InsertionRequest,
} from "@/board/interaction/viewport-controls";
import { designBounds, resolvePositions } from "@/board/layout";
import { type ScreenRect, toScreenRect } from "@/board/picking";
import { selectNodes } from "@/board/store";
import {
  type BoardView,
  type BoardViewState,
  createBoardView,
  type PendingConnection,
} from "@/render/board-view";

import { BoardContextMenu } from "./board-context-menu";
import { ComponentPalette } from "./component-palette";
import { readInsertionCounts, recordInsertion } from "./component-preferences";
import { useDesignStore } from "./design-provider";
import { EdgeOverlayPanel } from "./edge-panel-overlay";
import { useFindings } from "./findings-provider";
import { InsertionMenu } from "./insertion-menu";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { components } from "./registry";
import { ScenarioLog } from "./scenario-log";
import { useSolution, useSolvedDesign, useSolveInput } from "./solution-provider";
import { StatusBadgeTooltip } from "./status-badge-tooltip";

import type { Camera, Point } from "@/board/projection";
import type { Gesture } from "@/board/store";
import type { Design } from "kzkt/design/design";
import type { DesignStore } from "kzkt/design/store";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * The Pixi boundary. Everything below this file touches `window`, `Application`
 * and `requestAnimationFrame`, so this module must never be evaluated on the
 * server — `workspace.tsx` imports it dynamically with `ssr: false`.
 *
 * The host element and the design lifecycle live together on purpose: the div
 * and the `Application` that owns it have the same lifetime, and splitting them
 * across two components is part of what made the teardown race hard to see.
 *
 * It is also the seam between the stores and the renderer, and the direction is
 * the point. The renderer is told what to draw and never reads a store, which
 * is what keeps `render/` drivable from a fixture and the document drivable
 * with no canvas at all.
 */

const componentList = [...components.values()];

/** What the renderer draws as a ghost, or nothing while no component is carried. */
const carriedComponent = (gesture: Gesture): { component: string; at: Point } | undefined =>
  gesture.kind === "placing" ? { component: gesture.component, at: gesture.at } : undefined;

const marqueeRect = (gesture: Gesture): ScreenRect | undefined =>
  gesture.kind === "marquee" ? toScreenRect(gesture.fromScreen, gesture.toScreen) : undefined;

/** The rubber band starts at the port it was pulled from, not the node's centre. */
const pendingConnection = (
  gesture: Gesture,
  design: DesignStore,
  components: ReadonlyMap<string, ComponentDefinition>,
): PendingConnection | undefined => {
  if (gesture.kind !== "connect") return undefined;

  const designDocument = design.getState().design;
  const node = nodeById(designDocument, gesture.fromNode);
  const position = resolvePositions(designDocument).get(gesture.fromNode);
  const component = node ? components.get(node.component) : undefined;
  if (!position || !component) return undefined;

  /*
   * The dot the drag actually STARTED from, which is a thing it did not used to
   * be. `portAnchors` answered this from the port's key, and put every `out` on
   * the card's right — so pulling from a node's top drew a rubber band that
   * jumped to its right edge first. `candidateAnchors` is what drew the dot, so
   * asking it is what keeps the line under the pointer.
   */
  const anchor = candidateAnchors(() => ({ position, component }), gesture.fromNode).find(
    (each) => each.side === gesture.fromSide,
  );

  return { fromWorld: anchor?.point ?? position, toScreen: gesture.toScreen };
};

/**
 * The camera that frames a design, or `null` to leave the one we have.
 *
 * `null` for the single-node case deliberately, and it is the whole reason this
 * is a predicate rather than an unconditional fit: framing one 192-unit face in
 * a 700-pixel viewport zooms hard into a lone client, which is worse than the
 * default and is what every new draft and every starterless scenario opens as.
 */
/**
 * Breathing room around a framed design, in screen pixels.
 *
 * `fitCamera` already keeps a tenth back, which is a RATIO — so a wide board
 * gets a wide margin and a short one gets a thin one, and the outermost card's
 * label ends up nearly touching the top edge on a laptop. This is the fixed
 * part of the same idea, and it deliberately knows nothing about the inspector:
 * that panel is closed unless something is selected, so a camera that budgeted
 * for it would leave a gap on every board nobody had clicked.
 */
const FIT_PADDING = 24;

const fitToDesign = (camera: Camera, design: Design, host: HTMLElement): Camera | null => {
  if (design.nodes.length < 2) return null;

  const bounds = designBounds(design);
  const width = host.clientWidth - FIT_PADDING * 2;
  const height = host.clientHeight - FIT_PADDING * 2;
  if (!bounds || width <= 0 || height <= 0) return null;

  return fitCamera(camera, bounds, { width, height });
};

export function Board() {
  const hostRef = useRef<HTMLDivElement>(null);
  const designStore = useDesignStore();
  const interaction = useInteractionStore();
  const [insertion, setInsertion] = useState<InsertionRequest | undefined>(undefined);
  const solution = useSolution();
  const findings = useFindings();

  /**
   * One finding per edge, reduced here rather than in the renderer.
   *
   * The same direction `writeSegmentIds` goes in: this file is the seam between
   * the stores and the board, so what crosses it is resolved. `render/` holding
   * its own idea of which finding is worst would be a second ranking, and the
   * panel's is the one that exists.
   */
  const edgeFindings = useMemo(() => worstFindingBySubject(findings, "edge"), [findings]);

  /**
   * The worst finding naming each NODE, for the badge row under its card.
   *
   * Resolved here for the same reason the edge half is: the row is packed, so
   * its order is what makes a slot mean a mark, and the renderer, the pointer
   * and the tooltip all have to be reading one list.
   */
  const nodeFindings = useMemo(() => worstFindingBySubject(findings, "node"), [findings]);

  /**
   * The marks each edge draws, resolved ONCE and handed to both the renderer and
   * the pointer.
   *
   * The row is packed, so its order is what makes a slot mean a mark. Two
   * derivations would be two packings that agree until one of them changes.
   */
  const solvedDesign = useSolvedDesign();
  const edgeMarks = useMemo(
    () =>
      new Map(
        solvedDesign.edges.map((edge) => [edge.id, edgeMarkList(edge, edgeFindings.has(edge.id))]),
      ),
    [solvedDesign, edgeFindings],
  );

  /**
   * The chain the p99 waits on, walked here for the reason above.
   *
   * `setsCallerWait` alone is a spanning forest — every node's worst call is
   * flagged, on the path or not — so the walk from the workload's sources is
   * what turns it into the thing the board claims to show. The RESOLVED
   * workload — `useSolveInput().workload` — so the walk starts from the same
   * sources `solution` was actually computed against.
   */
  const { workload } = useSolveInput();
  const criticalEdges = useMemo(
    () => criticalPathEdges(solvedDesign, solution.edges, toSourceNodeIds(workload)),
    [solvedDesign, solution, workload],
  );

  /**
   * Which segments are writes, for the renderer's dash pattern. The same
   * RESOLVED `workload` `criticalEdges` above reads — not `state.workload`
   * pulled fresh from an imperative store subscription, which is how a
   * scenario-seeded design's dash pattern went stale the first time this was
   * written: the store's own workload can sit untouched while `scenarioId`
   * changes what is actually in effect.
   */
  const writeSegmentIds = useMemo(() => toWriteSegmentIds(workload), [workload]);

  /**
   * The live design handle, and the latest solution for the creation path to
   * pick up.
   *
   * `createBoardView` is async, so the effect below cannot close over a
   * solution that may have changed by the time it resolves — and the effect
   * must not depend on the solution either, or every traffic change would tear
   * the canvas down and build a new one.
   */
  const viewRef = useRef<BoardView | null>(null);
  const solutionRef = useRef(solution);
  const edgeFindingsRef = useRef(edgeFindings);
  const edgeMarksRef = useRef(edgeMarks);
  const nodeFindingsRef = useRef(nodeFindings);
  const criticalEdgesRef = useRef(criticalEdges);
  const writeSegmentIdsRef = useRef(writeSegmentIds);

  useEffect(() => {
    solutionRef.current = solution;
    viewRef.current?.update({ solution });
  }, [solution]);

  // Its own arm, like every subscription below: one pushed value per effect, so
  // a change to either is not a reason to re-push both. Findings are a separate
  // mechanism from the solve rather than a field of it — `FindingsProvider`
  // nests inside the solution provider precisely to say so.
  useEffect(() => {
    edgeFindingsRef.current = edgeFindings;
    viewRef.current?.update({ edgeFindings });
  }, [edgeFindings]);

  useEffect(() => {
    criticalEdgesRef.current = criticalEdges;
    viewRef.current?.update({ criticalEdges });
  }, [criticalEdges]);

  useEffect(() => {
    writeSegmentIdsRef.current = writeSegmentIds;
    viewRef.current?.update({ writeSegmentIds });
  }, [writeSegmentIds]);

  useEffect(() => {
    edgeMarksRef.current = edgeMarks;
    viewRef.current?.update({ edgeMarks });
  }, [edgeMarks]);

  useEffect(() => {
    nodeFindingsRef.current = nodeFindings;
    viewRef.current?.update({ nodeFindings });
  }, [nodeFindings]);

  // Stable, or the effect below tears the canvas down on every render.
  const onInsertRequested = useCallback((request: InsertionRequest) => {
    setInsertion(request);
  }, []);

  /**
   * A carried component becomes a node, where it was put down.
   *
   * Selected on arrival, which turns the inspector's component preview into the
   * node's own panel — same panel, same place, more detail, so committing reads
   * as a promotion rather than a context switch.
   */
  const placeCarried = useCallback(
    (componentId: string, at: Point) => {
      const component = components.get(componentId);
      if (!component) return;

      const nodeId = crypto.randomUUID();
      designStore.getState().dispatch(
        {
          op: "addNode",
          node: { id: nodeId, component: componentId, replicas: 1 },
          layout: { x: at.x, y: at.y },
        },
        `added ${component.name}`,
      );
      interaction.getState().setSelection(selectNodes([nodeId]));
    },
    [designStore, interaction],
  );

  /**
   * Framing on demand, for a document that was replaced rather than edited.
   *
   * The open-time fit below happens once and deliberately does not repeat —
   * refitting on every insertion would take the camera away from someone who
   * put it where they wanted it. But a scenario reset swaps in a design nobody
   * has seen, which is the same case that fit exists for and cannot be reached
   * from where the reset happens: `AttemptProvider` has the design and no
   * viewport. So it asks, and this answers.
   */
  const framingRequest = useInteraction((state) => state.framingRequest);
  useEffect(() => {
    if (framingRequest === 0) return;

    const host = hostRef.current;
    if (!host) return;

    const framed = fitToDesign(interaction.getState().camera, designStore.getState().design, host);
    if (framed) interaction.getState().setCamera(framed);
  }, [framingRequest, interaction, designStore]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    // Strict mode runs this effect twice and `createBoardView` is async, so the
    // first run's promise can resolve *after* the second has taken over. Without
    // this flag it parks its already-destroyed view in the ref, and the next
    // resize calls into a torn-down Application.
    const active = { current: true };
    const view = viewRef;

    // The view exists only once its async creation resolves, and subscriptions
    // start firing before that. Both are no-ops until it does, so the checks
    // live here rather than at each of the six call sites below.
    const update = (patch: Partial<BoardViewState>) => view.current?.update(patch);
    const requestRender = () => view.current?.requestRender();

    const pending = createBoardView(host).then((created) => {
      if (!active.current) return created;

      view.current = created;

      // Push what the stores already hold, then follow them. Subscriptions fire
      // only on change, so a canvas created after the last edit would otherwise
      // draw an empty board until something happened to move.
      const { camera, selection, gesture, hovered } = interaction.getState();
      const openingDesign = designStore.getState().design;

      // A design that arrives already built gets framed; one being authored
      // does not. The default camera is a guess about content nobody has seen,
      // and it is only ever right for the single seed node — a scenario's
      // starter opens with its first and last node off both edges, which reads
      // as a broken board rather than as a camera. Refitting on every insertion
      // would be the opposite mistake, taking the camera away from someone who
      // put it where they wanted it, so this happens once, at open.
      const framed = fitToDesign(camera, openingDesign, host);
      if (framed) interaction.getState().setCamera(framed);

      created.update({
        components: components,
        design: openingDesign,
        solution: solutionRef.current,
        camera: framed ?? camera,
        selection: selection.nodes,
        selectedEdges: selection.edges,
        selectedGroups: selection.groups,
        edgeFindings: edgeFindingsRef.current,
        edgeMarks: edgeMarksRef.current,
        nodeFindings: nodeFindingsRef.current,
        criticalEdges: criticalEdgesRef.current,
        hovered,
        writeSegmentIds: writeSegmentIdsRef.current,
        marquee: marqueeRect(gesture),
        pending: pendingConnection(gesture, designStore, components),
        placing: carriedComponent(gesture),
        // Read lazily rather than pushed on change: the loop asks once per
        // frame, so a predicate over the store cannot fall out of step with it
        // the way a cached flag could.
        isAnimating: () => interaction.getState().isRunning,
      });

      return created;
    });

    // `writeSegmentIds` used to have its own arm here, resolved straight from
    // the store. It reads through `useSolveInput()` and its own effect now —
    // see `writeSegmentIdsRef` above — the same path `criticalEdges` and every
    // other pushed value already took, rather than a second resolution this
    // subscription had to keep in step with theirs by hand.
    const unsubscribeDesign = designStore.subscribe((state, previous) => {
      if (state.design !== previous.design) update({ design: state.design });
    });

    const unsubscribeInteraction = interaction.subscribe((state, previous) => {
      if (state.camera !== previous.camera) update({ camera: state.camera });
      if (state.selection !== previous.selection) {
        update({
          selection: state.selection.nodes,
          selectedEdges: state.selection.edges,
          selectedGroups: state.selection.groups,
        });
      }
      if (state.hovered !== previous.hovered) update({ hovered: state.hovered });
      // The predicate reads this itself, but only when a frame is already being
      // drawn — and once paused, no frame is. Kicking one restarts the loop.
      if (state.isRunning !== previous.isRunning) requestRender();
      if (state.gesture === previous.gesture) return;

      update({
        marquee: marqueeRect(state.gesture),
        pending: pendingConnection(state.gesture, designStore, components),
        placing: carriedComponent(state.gesture),
      });
    });

    const detachControls = attachViewportControls({
      host,
      interaction,
      design: designStore,
      components: components,
      // The same ref the renderer draws from, so the pointer and the eye cannot be
      // looking at two different solve results.
      solution: () => solutionRef.current,
      // Likewise: the discs the pointer can hit are exactly the ones being drawn,
      // in exactly the order they were drawn in.
      edgeMarks: () => edgeMarksRef.current,
      // The badge row's length depends on it, and the pointer counts those marks.
      nodeFindings: () => nodeFindingsRef.current,
      onInsertRequested,
      onPlaced: placeCarried,
    });

    // Window-scoped, because nothing on the board can hold focus — a listener
    // on the host would never fire.
    const detachKeys = attachKeyboardControls({ interaction, design: designStore });

    const onResize = () => view.current?.resize();
    window.addEventListener("resize", onResize);

    return () => {
      active.current = false;
      detachControls();
      detachKeys();
      unsubscribeDesign();
      unsubscribeInteraction();
      window.removeEventListener("resize", onResize);
      void pending.then((created) => created.destroy());
      view.current = null;
    };
  }, [designStore, interaction, onInsertRequested, placeCarried]);

  const insertComponent = (component: ComponentDefinition, request: InsertionRequest) => {
    const nodeId = crypto.randomUUID();
    const inbound = component.ports.in?.[0]?.key;

    // One batch, so the node and the edge that justified it undo together. Half
    // an insertion is not a state anyone asked for.
    designStore.getState().dispatch(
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
              // The component just chosen from the menu is the one being
              // connected TO, so it is the one that decides.
              mode: component.inboundEdgeMode ?? "sync",
              fanout: 1,
            },
          },
        ],
      },
      `added ${component.name}`,
    );

    // Recorded against the SOURCE archetype, so the habit transfers: what
    // somebody usually hangs off a service is the same in every design they
    // open. `component-preferences.ts` has why it is not the node id.
    const from = sourceComponent(request)?.archetype;
    if (from) recordInsertion(from, component.id);

    setInsertion(undefined);
  };

  /** The component behind the port being dragged from, if it resolves. */
  const sourceComponent = (request: InsertionRequest) => {
    const node = nodeById(designStore.getState().design, request.fromNode);
    return node ? components.get(node.component) : undefined;
  };

  const accepts = (request: InsertionRequest) =>
    sourceComponent(request)?.ports.out?.find((port) => port.key === request.fromPort)?.accepts;

  /**
   * What has been inserted from an archetype like this one before.
   *
   * Read at menu time rather than held in state: it changes when the menu is
   * used, and a copy taken on mount would rank the second insertion by what was
   * true before the first.
   */
  const usedHere = (request: InsertionRequest) => {
    const archetype = sourceComponent(request)?.archetype;
    return archetype ? readInsertionCounts(archetype) : undefined;
  };

  const dismiss = () => {
    setInsertion(undefined);
  };

  return (
    <BoardContextMenu hostRef={hostRef}>
      <StatusBadgeTooltip hostRef={hostRef} />
      <EdgeOverlayPanel hostRef={hostRef} />
      <ScenarioLog />
      <ComponentPalette />
      {insertion && (
        <InsertionMenu
          components={componentList}
          accepts={accepts(insertion)}
          usedHere={usedHere(insertion)}
          at={insertion.atScreen}
          onChoose={(component) => {
            insertComponent(component, insertion);
          }}
          onDismiss={dismiss}
        />
      )}
    </BoardContextMenu>
  );
}
