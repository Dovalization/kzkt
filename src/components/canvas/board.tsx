"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { fitCamera } from "@/board/camera";
import { edgeMarksFor } from "@/board/edge-marks";
import { attachKeyboardControls } from "@/board/interaction/keyboard-controls";
import {
  attachViewportControls,
  type InsertionRequest,
} from "@/board/interaction/viewport-controls";
import { designBounds, resolvePositions } from "@/board/layout";
import { type ScreenRect, screenRectFrom } from "@/board/picking";
import { portAnchors } from "@/board/port-geometry";
import { nodeById } from "@/design/lookup";
import { attachCursorSource } from "@/realtime/interaction/cursor-source";
import {
  type BoardView,
  type BoardViewState,
  createBoardView,
  type HeldNode,
  type PendingConnection,
  type RemoteCursor,
} from "@/render/board-view";
import { initialsFrom } from "@/shared/lib/initials";
import { criticalPathEdges } from "@/simulation/critical-path";
import { worstFindingBySubject } from "@/simulation/rules/findings-pipeline";
import { sourceNodeIdsFrom, writeSegmentIdsFrom } from "@/simulation/workload";

import { BoardContextMenu } from "./board-context-menu";
import { useDesignStore } from "./design-provider";
import { EdgeHoverTooltip } from "./edge-hover-tooltip";
import { EdgeStatusTooltip } from "./edge-status-tooltip";
import { useFindings } from "./findings-provider";
import { InsertionMenu } from "./insertion-menu";
import { useInteractionStore } from "./interaction-provider";
import { useRealtimeStore } from "./realtime-provider";
import { components } from "./registry";
import { ScenarioLog } from "./scenario-log";
import { useSolution, useSolvedDesign, useSolveInput } from "./solution-provider";
import { StatusBadgeTooltip } from "./status-badge-tooltip";

import type { Camera } from "@/board/projection";
import type { Gesture } from "@/board/store";
import type { Design } from "@/design/design";
import type { DesignStore } from "@/design/store";
import type { RealtimeState } from "@/realtime/store";
import type { ComponentDef } from "@/registry/component";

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

/**
 * The roster and the cursor map, joined into what the board draws.
 *
 * Here rather than in `realtime/` because this file is the seam between the
 * stores and the renderer, and `RemoteCursor` is the renderer's language — a
 * realtime module producing one would be that context knowing what a board is.
 *
 * `name` is whatever the socket sent, which for a viewer is nothing at all
 * (`visibleTo`). Absent here therefore means "not entitled to know", and the
 * cursor layer renders an anonymous pointer rather than inventing a placeholder.
 */
const remoteCursorsFrom = (state: RealtimeState): RemoteCursor[] =>
  [...state.cursors].map(([connectionId, at]) => ({
    connectionId,
    at,
    name: state.participants.find((each) => each.connectionId === connectionId)?.name ?? undefined,
  }));

/**
 * Who is holding which node, in the renderer's language.
 *
 * **This client's own holds are dropped**, which is the point: you are never
 * shown to yourself, the same way the roster leaves you out and the server
 * drops your own cursor echo. It is also the same test `dispatch` uses to
 * decide whether to refuse an edit, so the mark and the refusal cannot disagree.
 *
 * Initials rather than a photo. A real avatar needs either a texture pipeline
 * in `render/` or a DOM layer over the canvas, and the DOM route fails the
 * overlay test on all three conditions — `docs/MILESTONE-17.md` step 5 records
 * the reasoning and the route back if photos are wanted.
 */
const heldNodesFrom = (state: RealtimeState): Map<string, HeldNode> => {
  const named = new Map(state.participants.map((each) => [each.connectionId, each.name ?? null]));

  return new Map(
    [...state.locks].flatMap(([nodeId, connectionId]) => {
      if (connectionId === state.selfConnectionId) return [];
      const name = named.get(connectionId) ?? null;
      return [[nodeId, { connectionId, initials: name === null ? "" : initialsFrom(name, null) }]];
    }),
  );
};

const marqueeRect = (gesture: Gesture): ScreenRect | undefined =>
  gesture.kind === "marquee" ? screenRectFrom(gesture.fromScreen, gesture.toScreen) : undefined;

/** The rubber band starts at the port it was pulled from, not the node's centre. */
const pendingFor = (
  gesture: Gesture,
  design: DesignStore,
  components: ReadonlyMap<string, ComponentDef>,
): PendingConnection | undefined => {
  if (gesture.kind !== "connect") return undefined;

  const designDocument = design.getState().design;
  const node = nodeById(designDocument, gesture.fromNode);
  const position = resolvePositions(designDocument).get(gesture.fromNode);
  const component = node ? components.get(node.component) : undefined;
  if (!position || !component) return undefined;

  const anchor = portAnchors(position, component).find(
    (each) => each.side === "out" && each.key === gesture.fromPort,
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
const fitToDesign = (camera: Camera, design: Design, host: HTMLElement): Camera | null => {
  if (design.nodes.length < 2) return null;

  const bounds = designBounds(design);
  const { clientWidth: width, clientHeight: height } = host;
  if (!bounds || width === 0 || height === 0) return null;

  return fitCamera(camera, bounds, { width, height });
};

export function Board() {
  const hostRef = useRef<HTMLDivElement>(null);
  const designStore = useDesignStore();
  const interaction = useInteractionStore();
  const [insertion, setInsertion] = useState<InsertionRequest | undefined>(undefined);
  /**
   * The store HANDLE, not a slice — `null` whenever there is no room.
   *
   * Deliberately not `useRealtime()`: that subscribes through React, and
   * cursors arrive at 5Hz per person. Re-rendering this subtree at pointer rate
   * is the cost that killed the HTML overlay, so the subscription below pushes
   * straight into the view and never touches React state.
   */
  const realtime = useRealtimeStore();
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
        solvedDesign.edges.map((edge) => [edge.id, edgeMarksFor(edge, edgeFindings.has(edge.id))]),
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
    () => criticalPathEdges(solvedDesign, solution.edges, sourceNodeIdsFrom(workload)),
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
  const writeSegmentIds = useMemo(() => writeSegmentIdsFrom(workload), [workload]);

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
        pending: pendingFor(gesture, designStore, components),
        // Whoever was already in the room before this canvas existed. The
        // subscription below only fires on change, so a board created after
        // somebody joined would otherwise show nobody until they moved.
        cursors: realtime ? remoteCursorsFrom(realtime.getState()) : [],
        heldNodes: realtime ? heldNodesFrom(realtime.getState()) : new Map(),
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
        pending: pendingFor(state.gesture, designStore, components),
      });
    });

    /*
     * Cursors go straight from the socket to the renderer.
     *
     * Not through React: this fires at 5Hz per person, and the board is
     * subscribed to by the whole canvas subtree. `participants` is watched too
     * because a name arriving after a cursor — which is the normal order on
     * join — has to relabel a pointer that is already on the board.
     */
    const unsubscribeRealtime = realtime?.subscribe((state, previous) => {
      if (state.locks !== previous.locks || state.selfConnectionId !== previous.selfConnectionId) {
        update({ heldNodes: heldNodesFrom(state) });
      }
      if (state.cursors === previous.cursors && state.participants === previous.participants) {
        return;
      }
      update({ cursors: remoteCursorsFrom(state), heldNodes: heldNodesFrom(state) });
    });

    /*
     * And this pointer goes the other way. Attached only when there is a room,
     * so a scenario and a solo design add no listener at all rather than one
     * that publishes into nothing.
     */
    const detachCursorSource = realtime
      ? attachCursorSource({
          host,
          camera: () => interaction.getState().camera,
          publish: (at) => {
            realtime.getState().moveCursor(at);
          },
        })
      : undefined;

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
      detachCursorSource?.();
      unsubscribeRealtime?.();
      unsubscribeDesign();
      unsubscribeInteraction();
      window.removeEventListener("resize", onResize);
      void pending.then((created) => created.destroy());
      view.current = null;
    };
  }, [designStore, interaction, realtime, onInsertRequested]);

  const insertComponent = (component: ComponentDef, request: InsertionRequest) => {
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

    setInsertion(undefined);
  };

  const acceptsFor = (request: InsertionRequest) => {
    const node = nodeById(designStore.getState().design, request.fromNode);
    const component = node ? components.get(node.component) : undefined;
    return component?.ports.out?.find((port) => port.key === request.fromPort)?.accepts;
  };

  const dismiss = () => {
    setInsertion(undefined);
  };

  return (
    <BoardContextMenu hostRef={hostRef}>
      <StatusBadgeTooltip hostRef={hostRef} />
      <EdgeStatusTooltip hostRef={hostRef} />
      <EdgeHoverTooltip hostRef={hostRef} />
      <ScenarioLog />
      {insertion && (
        <InsertionMenu
          components={componentList}
          accepts={acceptsFor(insertion)}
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
