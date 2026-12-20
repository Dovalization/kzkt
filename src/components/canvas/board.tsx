"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";

import { getEdge, getNode } from "kzkt/design/lookup";
import { findCriticalPathEdgeIds } from "kzkt/simulation/critical-path";
import { buildWorstFindingBySubject } from "kzkt/simulation/rules/findings-pipeline";
import { toSourceNodeIds, toWriteRequestClassIds } from "kzkt/simulation/workload";

import { zoomCamera } from "@/board/camera";
import { findCrowdings } from "@/board/clearance";
import { buildSolvedReplicaCounts, toDrawnAttachments } from "@/board/drawn-attachment";
import { buildEdgeAttachments, buildEndpointLookup } from "@/board/edge-attachments";
import { resolveEdgeAttachments } from "@/board/edge-attachments";
import { buildEdgeBadgeKinds } from "@/board/edge-badges";
import { buildEdgePath, getFlowThrough } from "@/board/edge-geometry";
import {
  findLandingUnder,
  getPreviewPath,
  PENDING_EDGE,
  PENDING_TARGET,
  type PendingEnd,
  withPendingEnd,
} from "@/board/edge-preview";
import { buildCandidatePorts } from "@/board/edge-slots";
import { buildFittedCamera } from "@/board/fit-to-design";
import { getGroupKindsById } from "@/board/group-kinds";
import { createFooterHold, type FooterHold } from "@/board/interaction/footer-hold";
import { attachKeyboardControls } from "@/board/interaction/keyboard-controls";
import { buildLandingPositions, withMovedNodes } from "@/board/interaction/move-landing";
import { planPlaceNode, planSpliceNode } from "@/board/interaction/place-node";
import { attachViewportControls } from "@/board/interaction/viewport-controls";
import { resolvePositions } from "@/board/layout";
import { collectNodesWithBadges } from "@/board/node-badges";
import { getOpenFooterDrop, toDrawnPort } from "@/board/node-frame";
import { type ScreenRect, toScreenRect } from "@/board/picking";
import { setTargetScale } from "@/board/pointer-targets";
import { buildProjector } from "@/board/projection";
import { buildNodeSelection, getCandidateNode } from "@/board/store";
import { buildRevealedCamera, getSubjectAnchor } from "@/board/subject-links";
import { useSidebarIfProvided } from "@/components/ui/sidebar";
import { toast } from "@/components/ui/toast";
import { createBoardView } from "@/render/board-view";
import { type BoardView, type BoardViewState } from "@/render/board-view-state";
import { type PendingConnection } from "@/render/graph-layer";
import { HELD_CARD_ID } from "@/render/held-card";
import { animatesOnOpen, isSoftwareRendererName } from "@/render/software-renderer";

import { BoardContextMenu } from "./board-context-menu";
import { readAnimateOnOpenChoice } from "./board-preferences";
import { useBottomPanel } from "./bottom-panel";
import { ComponentPalette } from "./component-palette";
import { recordInsertion } from "./component-preferences";
import { useDesignStore } from "./design-provider";
import { EdgeOverlayPanel } from "./edge-panel-overlay";
import { useFindings } from "./findings-provider";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { PlacementHint } from "./placement-hint";
import { readInspectorCoverPx } from "./read-inspector-cover";
import { components } from "./registry";
import { requestClassLatencies } from "./request-class-latency";
import { ScenarioPanel } from "./scenario-panel";
import { useSolution, useSolvedDesign, useSolveInput } from "./solution-provider";
import { StatusBadgeTooltip } from "./status-badge-tooltip";
import { TRAFFIC_STRIP_HEIGHT_PROPERTY } from "./traffic-strip";
import { useInspectorClearance } from "./use-inspector-clearance";
import { useReframeOnPanelChoice } from "./use-reframe-on-panel-choice";
import { useReframeOnStripToggle } from "./use-reframe-on-strip-toggle";
import { WaitsOnTooltip } from "./waits-on-tooltip";

import type { SnapStep } from "@/board/grid";
import type { Camera, Point, Projector } from "@/board/projection";
import type { PlacementSource } from "@/board/store";
import type { Gesture } from "@/board/store";
import type { DesignStore } from "@/design/store";
import type { Design, EdgeSide } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * The Pixi boundary. Everything below this file touches `window`, `Application`
 * and `requestAnimationFrame`, so this module must never be evaluated on the
 * server — `canvas.tsx` imports it dynamically with `ssr: false`.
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

/**
 * What the renderer draws as a held card, or nothing while no component is held.
 *
 * `isRefused` rides along because the held card has to READ as unplaceable before
 * the click rather than after it (N4) — and the answer is the same `findCrowdings`
 * the click itself will ask, so the mark and the refusal cannot disagree.
 */
const heldComponent = (
  gesture: Gesture,
  design: Design,
): { component: string; at: Point; isRefused: boolean } | undefined =>
  gesture.kind === "placement"
    ? {
        component: gesture.component,
        at: gesture.at,
        isRefused:
          findCrowdings(resolvePositions(design), new Map([[HELD_CARD_ID, gesture.at]])).length > 0,
      }
    : undefined;

/**
 * `?targets=<n>` grows the board's small marks, for driving it from a script.
 *
 * Read here because `board/` may not touch the DOM and this is the seam that already
 * mounts the board. Once, at mount: it is a debug knob rather than board state, and
 * nothing in the product changes it. `pointer-targets.ts` says why it exists.
 */
const readTargetScale = () => {
  const asked = new URLSearchParams(window.location.search).get("targets");
  setTargetScale(asked === null ? 1 : Number(asked));
};

/**
 * What the board SHOWS while a selection is moved, which is not what the
 * document says.
 *
 * A move writes nothing until it lands, so the arrangement the drop would leave
 * exists only here: the design is rebuilt with the moved cards at their
 * landing and lifted above everything, and the eight readers that take positions
 * from a design — edges, group panels, edge labels, highlights — follow it
 * without knowing a gesture is running.
 *
 * `isRefused` is the same `findCrowdings` the release itself will ask, so the red
 * the user sees and the refusal they get cannot disagree.
 */
const buildMovedBoard = (
  gesture: Gesture,
  document: Design,
  step: SnapStep,
): Pick<BoardViewState, "design" | "move"> => {
  if (gesture.kind !== "move") return { design: document, move: undefined };

  const landing = buildLandingPositions(gesture, gesture.travel, step);
  if (landing.size === 0) return { design: document, move: undefined };

  return {
    design: withMovedNodes(document, landing, step),
    move: {
      nodeIds: new Set(landing.keys()),
      isRefused: findCrowdings(resolvePositions(document), landing).length > 0,
    },
  };
};

/**
 * Whether an END is looking for a side to land on.
 *
 * `pending` is not the same question: it is also set while a chosen component
 * follows the pointer, and there the click PLACES the node — so a card offering
 * its ports as targets would take that click. `pickAt` gates on the same two
 * gestures, which is what keeps the dots the eye sees and the targets the
 * pointer takes one set.
 */
/**
 * Whether the board is holding something the document does not have yet.
 *
 * All three gestures that put something in the air: a new edge pulled from a
 * port, an end lifted off an existing one, and a component held from the
 * palette. What it gates is that the board draws the arrangement the drop
 * WOULD leave rather than the one it has.
 *
 * It was two predicates under two names — `isConnecting` on the hit test's side
 * and `isAiming` on the renderer's — computing the identical expression in two
 * files. One concept spelled two ways across exactly the two halves that have
 * to agree about what is drawn and what is hittable is the drift `BoardShowing`
 * exists to stop.
 */
const isHoldingSomething = (gesture: Gesture): boolean =>
  gesture.kind === "newEdge" || gesture.kind === "edgeEnd" || gesture.kind === "placement";

/**
 * The edge whose own line is hidden while one of its ends is being held.
 *
 * Two gestures hold one, not one: the end follows the pointer, and then — if it
 * was let go over empty board — it follows the held card of the node the palette
 * was asked for. Missing the second left the old connection drawn beside the
 * one being aimed, which is the thing hiding it exists to prevent.
 */
const heldEdgeId = (gesture: Gesture): string | undefined => {
  if (gesture.kind === "edgeEnd") return gesture.edgeId;

  return gesture.kind === "placement" ? gesture.from?.repoints?.edgeId : undefined;
};

const marqueeRect = (gesture: Gesture): ScreenRect | undefined =>
  gesture.kind === "marquee"
    ? toScreenRect(gesture.startScreenPoint, gesture.currentScreenPoint)
    : undefined;

/**
 * What the board draws while an end is in the air: the line, and the design it would leave behind.
 *
 * The rubber band starts at the port it was pulled from, not the centre of the node. The ports either
 * side move, not just the line: an end leaving a side re-spaces what stays behind, and an end arriving
 * re-spaces what is already there. Drawing the whole board from the provisional design is what makes
 * the release change nothing that the user had not already seen.
 */
/**
 * Where the loose end is pointing, and the route it would take to get there.
 *
 * Over an anchor, both are exact and come from the same resolve the release
 * will do. Over open board there is no route to resolve, so the elbow the
 * renderer draws is the honest answer and `path` is absent.
 */
const aimedAt = (
  toScreen: Point,
  design: Design,
  projector: Projector,
  pending: Omit<PendingEnd, "onto">,
  candidateNodeId: string | undefined,
  openFooterNodeIds: ReadonlySet<string>,
  solvedReplicaCounts: ReadonlyMap<string, number>,
):
  | {
      toWorld: Point;
      toSide?: EdgeSide;
      path?: readonly Point[];
      provisional?: Design;
      /** Where the loose end stands, for `PENDING_TARGET` to be looked up at. */
      phantom?: Point;
    }
  | undefined => {
  const world = projector.unproject(toScreen);
  if (!world) return undefined;

  const landing = findLandingUnder(
    world,
    design,
    components,
    projector,
    candidateNodeId,
    openFooterNodeIds,
    pending.edgeId,
  );
  /*
   * Over open board there is no route to preview and no side to arrive by — but
   * the SOURCE still re-spaces, because the edge being pulled is one more edge
   * leaving that side whether or not it has found a home yet. `PENDING_TARGET`
   * is what gives it somewhere to be. `edge-preview.ts`.
   */
  if (!landing)
    return {
      toWorld: world,
      provisional: withPendingEnd(design, components, pending),
      phantom: world,
    };

  const landed = {
    ...pending,
    onto: {
      node: landing.node,
      // A dot names the side and the PORT, so the preview draws the line where the release
      // will put it. A face names neither, and the board chooses, as it does on release.
      ...(landing.side === undefined ? {} : { side: landing.side }),
      ...(landing.slot === undefined ? {} : { slot: landing.slot }),
    },
  };
  const path = getPreviewPath(design, components, landed, openFooterNodeIds, solvedReplicaCounts);
  const arrival = pending.end === "to" ? path?.at(-1) : path?.[0];

  return {
    toWorld: landing.point ?? arrival ?? world,
    ...(landing.side === undefined ? {} : { toSide: landing.side }),
    ...(path ? { path } : {}),
    // The board draws from this while it exists, so every edge on the two cards
    // either side of the drag moves to the slot the release will give it.
    ...(path ? { provisional: withPendingEnd(design, components, landed) } : {}),
  };
};

const aimingState = (
  gesture: Gesture,
  design: DesignStore,
  components: ReadonlyMap<string, ComponentDefinition>,
  projector: Projector,
  /** The footers drawn open, so both ends of the line sit where the board draws a bottom port. */
  openFooterNodeIds: ReadonlySet<string>,
  /** The fleets the board draws, so a bottom end looks to stop where the stack does. */
  solvedReplicaCounts: ReadonlyMap<string, number>,
): {
  pending: PendingConnection | undefined;
  provisional: Design | undefined;
  phantom: Point | undefined;
} => {
  /*
   * Two gestures draw the same line, which is the point of the whole shape: an
   * edge pulled out of a port, and that same edge once it has been told what to
   * reach and is following the thing it will reach. The second is the first
   * with its loose end tied to a held card.
   */
  const designDocument = design.getState().design;
  const candidateNodeId = getCandidateNode(gesture);
  const positions = resolvePositions(designDocument);
  const lookup = buildEndpointLookup(designDocument, components);

  const from =
    gesture.kind === "newEdge"
      ? {
          node: gesture.fromNodeId,
          side: gesture.fromSide,
          // Unprojected here, because the router works in world units — the same
          // ones a committed edge is routed in.
          ...aimedAt(
            gesture.currentScreenPoint,
            designDocument,
            projector,
            {
              edgeId: undefined,
              end: "to",
              pinnedEnd: {
                node: gesture.fromNodeId,
                port: gesture.fromPortName,
              },
            },
            candidateNodeId,
            openFooterNodeIds,
            solvedReplicaCounts,
          ),
        }
      : // An end picked up off an existing edge draws the same line from the end
        // that stayed put — the third gesture to share this shape.
        gesture.kind === "edgeEnd"
        ? {
            node: gesture.pinnedEndNodeId,
            side: gesture.pinnedEndSide,
            ...aimedAt(
              gesture.currentScreenPoint,
              designDocument,
              projector,
              {
                edgeId: gesture.edgeId,
                end: gesture.end,
                pinnedEnd: {
                  node: gesture.pinnedEndNodeId,
                  port: undefined,
                },
              },
              candidateNodeId,
              openFooterNodeIds,
              solvedReplicaCounts,
            ),
          }
        : gesture.kind === "placement" && gesture.from
          ? { node: gesture.from.nodeId, side: gesture.from.side, toWorld: gesture.at }
          : undefined;
  if (!from?.toWorld) return { pending: undefined, provisional: undefined, phantom: undefined };

  const node = getNode(designDocument, from.node);
  const position = positions.get(from.node);
  const component = node ? components.get(node.componentId) : undefined;
  if (!position || !component)
    return { pending: undefined, provisional: undefined, phantom: undefined };

  /*
   * The SLOT the pending edge takes, not the middle of the side it leaves by.
   *
   * `buildCandidatePorts` answered this and gives one point per side — the middle
   * — which was right while the source drew one edge per side and wrong the
   * moment it re-spaced. With three edges leaving at ±18 and 0 the line still
   * started at 0 whichever slot the pending edge had sorted into, so it came
   * out of the middle of the fan and crossed whatever was above or below it.
   *
   * The provisional design already knows: it is the one the source re-spaced
   * IN, and the pending edge is an ordinary claim there. Asking it is what
   * keeps the line, the dots and the re-spaced neighbours one answer — and it
   * is the same reason `findLandingUnder` stopped doing its own walk.
   */
  const provisional = "provisional" in from ? (from.provisional as Design | undefined) : undefined;
  const getDrop = (nodeId: string) => getOpenFooterDrop(openFooterNodeIds, nodeId);
  const pulled = provisional
    ? toDrawnAttachments(
        provisional,
        resolveEdgeAttachments(provisional, (id) => {
          if (id === PENDING_TARGET && "phantom" in from && from.phantom)
            return { position: from.phantom, component: undefined };
          return lookup(id);
        }),
        getDrop,
        solvedReplicaCounts,
      ).get(gesture.kind === "edgeEnd" ? gesture.edgeId : PENDING_EDGE)
    : undefined;

  const stayedPut = gesture.kind === "edgeEnd" && gesture.end === "from" ? "to" : "from";
  const placedPort = buildCandidatePorts(() => ({ position, component }), from.node).find(
    (each) => each.side === from.side,
  );
  const anchor = pulled
    ? { point: pulled[stayedPut] }
    : placedPort && toDrawnPort(placedPort, getDrop(from.node));

  return {
    pending: {
      fromNodeId: from.node,
      pinnedEndPoint: anchor?.point ?? position,
      fromSide: from.side,
      heldEndPoint: from.toWorld,
      ...(gesture.kind === "edgeEnd" ? { heldEdgeId: gesture.edgeId } : {}),
      ...("toSide" in from && from.toSide ? { toSide: from.toSide } : {}),
      ...("path" in from && from.path ? { path: from.path } : {}),
    },
    provisional: "provisional" in from ? (from.provisional as Design | undefined) : undefined,
    phantom: "phantom" in from ? from.phantom : undefined,
  };
};

/**
 * What the traffic strip covers at the top of the board, in screen pixels. It reports its height
 * as a custom property on the canvas grid, which the board's host inherits, and it is zero while
 * the strip is shut.
 */
const getCoveredTopPx = (host: HTMLElement): number =>
  Number.parseFloat(getComputedStyle(host).getPropertyValue(TRAFFIC_STRIP_HEIGHT_PROPERTY)) || 0;

const fitToDesign = (
  camera: Camera,
  design: Design,
  host: HTMLElement,
  panelHeight: number,
): Camera | null => {
  const screen = { width: host.clientWidth, height: host.clientHeight };
  const covered = { coveredTopPx: getCoveredTopPx(host), coveredBottomPx: panelHeight };

  return buildFittedCamera(camera, design, screen, covered);
};

export function Board() {
  const hostRef = useRef<HTMLDivElement>(null);
  useInspectorClearance(hostRef);
  const isMobile = useSidebarIfProvided()?.isMobile ?? false;
  const designStore = useDesignStore();
  const interaction = useInteractionStore();
  const { panelHeight, activeId, isCollapsed } = useBottomPanel();
  const panelHeightRef = useRef(panelHeight);
  // The camera the board last framed. While the store still holds it, nobody has moved the camera.
  const framedCameraRef = useRef<Camera | null>(null);
  const solution = useSolution();
  const findings = useFindings();

  /**
   * One finding per edge, reduced here rather than in the renderer.
   *
   * The same direction `writeRequestClassIds` goes in: this file is the seam between
   * the stores and the board, so what crosses it is resolved. `render/` holding
   * its own idea of which finding is worst would be a second ranking, and the
   * panel's is the one that exists.
   */
  const edgeFindings = useMemo(() => buildWorstFindingBySubject(findings, "edge"), [findings]);

  /**
   * The worst finding naming each NODE, for the badge row under its card.
   *
   * Resolved here for the same reason the edge half is: the row is packed, so
   * its order is what makes a slot mean a mark, and the renderer, the pointer
   * and the tooltip all have to be reading one list.
   */
  const nodeFindings = useMemo(() => buildWorstFindingBySubject(findings, "node"), [findings]);

  /**
   * The marks each edge draws, resolved ONCE and handed to both the renderer and
   * the pointer.
   *
   * The row is packed, so its order is what makes a slot mean a mark. Two
   * derivations would be two packings that agree until one of them changes.
   */
  const solvedDesign = useSolvedDesign();
  const edgeBadges = useMemo(
    () =>
      new Map(
        solvedDesign.edges.map((edge) => [
          edge.id,
          buildEdgeBadgeKinds(edge, edgeFindings.has(edge.id)),
        ]),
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
  const criticalEdges = useMemo(() => {
    // The header names the slowest request class when there are two or more, so the path is that
    // class's. The headline flags merge every class into one path that no request takes.
    const latencies = requestClassLatencies(solution.system, workload);
    const slowestRequestClassId = latencies.length > 1 ? latencies[0]?.requestClassId : undefined;
    return findCriticalPathEdgeIds(
      solvedDesign,
      solution.edges,
      toSourceNodeIds(workload),
      slowestRequestClassId,
    );
  }, [solvedDesign, solution, workload]);

  /**
   * Which request classes are writes, for the renderer's dash pattern. The same
   * RESOLVED `workload` `criticalEdges` above reads — not `state.workload`
   * pulled fresh from an imperative store subscription, which is how a
   * scenario-seeded design's dash pattern went stale the first time this was
   * written: the store's own workload can sit untouched while `scenarioId`
   * changes what is actually in effect.
   */
  const writeRequestClassIds = useMemo(() => toWriteRequestClassIds(workload), [workload]);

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
  const solvedReplicaCounts = useMemo(
    () => buildSolvedReplicaCounts(solution?.nodes ?? {}),
    [solution],
  );
  const solvedReplicaCountsRef = useRef(solvedReplicaCounts);
  const edgeFindingsRef = useRef(edgeFindings);
  const edgeBadgesRef = useRef(edgeBadges);
  const nodeFindingsRef = useRef(nodeFindings);
  const openFootersRef = useRef<ReadonlySet<string>>(new Set());
  const footerHoldRef = useRef<FooterHold | null>(null);
  const criticalEdgesRef = useRef(criticalEdges);
  const writeRequestClassIdsRef = useRef(writeRequestClassIds);

  // Before the board draws anything, so the first frame is already at the asked size.
  useEffect(readTargetScale, []);

  // One patch, so the stacks and the edge ends never draw from two different solves.
  useEffect(() => {
    solutionRef.current = solution;
    solvedReplicaCountsRef.current = solvedReplicaCounts;
    viewRef.current?.applyViewPatch({ solution, solvedReplicaCounts });
  }, [solution, solvedReplicaCounts]);

  // Its own arm, like every subscription below: one pushed value per effect, so
  // a change to either is not a reason to re-push both. Findings are a separate
  // mechanism from the solve rather than a field of it — `FindingsProvider`
  // nests inside the solution provider precisely to say so.
  useEffect(() => {
    edgeFindingsRef.current = edgeFindings;
    viewRef.current?.applyViewPatch({ edgeFindings });
  }, [edgeFindings]);

  useEffect(() => {
    criticalEdgesRef.current = criticalEdges;
    viewRef.current?.applyViewPatch({ criticalEdges });
  }, [criticalEdges]);

  useEffect(() => {
    writeRequestClassIdsRef.current = writeRequestClassIds;
    viewRef.current?.applyViewPatch({ writeRequestClassIds });
  }, [writeRequestClassIds]);

  useEffect(() => {
    edgeBadgesRef.current = edgeBadges;
    viewRef.current?.applyViewPatch({ edgeBadges });
  }, [edgeBadges]);

  useEffect(() => {
    nodeFindingsRef.current = nodeFindings;
    viewRef.current?.applyViewPatch({ nodeFindings });
  }, [nodeFindings]);

  useEffect(() => {
    const hold = createFooterHold((open) => {
      openFootersRef.current = open;
      viewRef.current?.applyViewPatch({ openFooterNodeIds: open });
    });
    footerHoldRef.current = hold;
    return hold.stop;
  }, []);

  useEffect(() => {
    footerHoldRef.current?.recordNodesWithBadges(
      collectNodesWithBadges(solution?.nodes ?? {}, nodeFindings),
    );
  }, [solution, nodeFindings]);

  /**
   * A held component becomes a node, where it was put down.
   *
   * Selected on arrival, which turns the inspector's component preview into the
   * node's own panel: same panel, same place, more detail, so committing reads
   * as a promotion rather than a context switch.
   */
  /** Which way the split edge was running where the component landed on it. */
  const flowThroughAt = (document: Design, edgeId: string, at: Point) => {
    const attachment = buildEdgeAttachments(document, components).get(edgeId);
    return attachment
      ? getFlowThrough(buildEdgePath(attachment.from, attachment.to, attachment), at)
      : undefined;
  };

  const placeHeld = useCallback(
    (
      componentId: string,
      at: Point,
      from: PlacementSource | undefined,
      onto: string | undefined,
    ) => {
      const component = components.get(componentId);
      if (!component) return;

      const nodeId = crypto.randomUUID();
      const document = designStore.getState().design;
      const split = onto ? getEdge(document, onto) : undefined;
      const label = split ? `inserted ${component.title}` : `added ${component.title}`;
      const positions = resolvePositions(document);
      const sourceNode = from ? getNode(document, from.nodeId) : undefined;
      const source = sourceNode ? components.get(sourceNode.componentId) : undefined;

      designStore.getState().dispatch(
        {
          op: "batch",
          label,
          commands:
            split && onto
              ? planSpliceNode({
                  component,
                  nodeId,
                  edgeId: onto,
                  onwardId: crypto.randomUUID(),
                  edge: split,
                  design: document,
                  components,
                  at,
                  // The direction the line was travelling where it was dropped
                  // on, so the wire keeps flowing through the new card.
                  step: interaction.getState().snapStep,
                  through: flowThroughAt(document, onto, at),
                })
              : planPlaceNode({
                  component,
                  nodeId,
                  edgeId: crypto.randomUUID(),
                  at,
                  from,
                  source,
                  sourcePoint: from ? positions.get(from.nodeId) : undefined,
                }),
        },
        label,
      );

      // Recorded against the SOURCE archetype, so the habit transfers: what
      // somebody usually hangs off a service is the same in every design they
      // open. `component-preferences.ts` has why it is not the node id.
      const sourceArchetype = source?.archetype;
      if (sourceArchetype) recordInsertion(sourceArchetype, componentId);

      interaction.getState().setSelection(buildNodeSelection([nodeId]));
      interaction.getState().requestNameFocus(nodeId);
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

    const framed = fitToDesign(
      interaction.getState().camera,
      designStore.getState().design,
      host,
      panelHeightRef.current,
    );
    if (!framed) return;

    framedCameraRef.current = framed;
    interaction.getState().setCamera(framed);
  }, [framingRequest, interaction, designStore]);

  useEffect(() => {
    panelHeightRef.current = panelHeight;
    viewRef.current?.applyViewPatch({ coveredBottomPx: panelHeight });
  }, [panelHeight]);

  const fitDesignAbovePanel = (heightPx: number) => {
    const host = hostRef.current;
    const { camera, setCamera } = interaction.getState();
    const isStillFramed = host !== null && camera === framedCameraRef.current;
    if (!isStillFramed) return;

    const framed = fitToDesign(camera, designStore.getState().design, host, heightPx);
    if (!framed) return;

    framedCameraRef.current = framed;
    setCamera(framed);
  };
  useReframeOnPanelChoice({ panelHeight, activeId, isCollapsed }, fitDesignAbovePanel);

  const isTrafficStripOpen = useInteraction((state) => state.isTrafficStripOpen);
  useReframeOnStripToggle(isTrafficStripOpen, () => {
    fitDesignAbovePanel(panelHeightRef.current);
  });

  const zoomRequest = useInteraction((state) => state.zoomRequest);
  useEffect(() => {
    if (zoomRequest.count === 0) return;

    const host = hostRef.current;
    if (!host) return;

    const size = { width: host.clientWidth, height: host.clientHeight };
    const middle = { x: size.width / 2, y: size.height / 2 };
    const { camera, setCamera } = interaction.getState();
    setCamera(zoomCamera(camera, size, middle, zoomRequest.factor));
  }, [zoomRequest, interaction]);

  const revealRequest = useInteraction((state) => state.revealRequest);
  useEffect(() => {
    if (revealRequest.count === 0 || revealRequest.subject === undefined) return;

    const host = hostRef.current;
    if (!host) return;

    const anchor = getSubjectAnchor(
      revealRequest.subject,
      designStore.getState().design,
      components,
    );
    if (!anchor) return;

    const size = { width: host.clientWidth, height: host.clientHeight };
    const covered = {
      coveredTopPx: getCoveredTopPx(host),
      coveredBottomPx: panelHeightRef.current,
      coveredRightPx: isMobile ? 0 : readInspectorCoverPx(),
    };
    const { camera, setCamera } = interaction.getState();
    setCamera(buildRevealedCamera(camera, anchor, size, covered));
  }, [revealRequest, interaction, designStore, isMobile]);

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
    const update = (patch: Partial<BoardViewState>) => view.current?.applyViewPatch(patch);

    /** The camera as a projector, for the one line that needs to project. */
    const toProjector = (camera: Camera) =>
      buildProjector(camera, { width: host.clientWidth, height: host.clientHeight });
    const requestRender = () => view.current?.requestRender();

    const pending = createBoardView(host).then((created) => {
      if (!active.current) return created;

      view.current = created;

      const isSoftwareRenderer = isSoftwareRendererName(created.rendererName);
      interaction.getState().setSoftwareRenderer(isSoftwareRenderer);
      if (!animatesOnOpen(readAnimateOnOpenChoice(), isSoftwareRenderer)) {
        interaction.getState().setAnimating(false);
      }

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
      const framed = fitToDesign(camera, openingDesign, host, panelHeightRef.current);
      if (framed) {
        framedCameraRef.current = framed;
        interaction.getState().setCamera(framed);
      }

      const opening = framed ?? camera;

      created.applyViewPatch({
        components: components,
        design: openingDesign,
        solution: solutionRef.current,
        solvedReplicaCounts: solvedReplicaCountsRef.current,
        camera: opening,
        selectedNodeIds: selection.nodes,
        selectedEdgeIds: selection.edges,
        selectedGroupIds: selection.groups,
        groupKindsById: getGroupKindsById(openingDesign),
        edgeFindings: edgeFindingsRef.current,
        edgeBadges: edgeBadgesRef.current,
        coveredBottomPx: panelHeightRef.current,
        nodeFindings: nodeFindingsRef.current,
        openFooterNodeIds: openFootersRef.current,
        criticalEdges: criticalEdgesRef.current,
        hovered,
        writeRequestClassIds: writeRequestClassIdsRef.current,
        marquee: marqueeRect(gesture),
        ...aimingState(
          gesture,
          designStore,
          components,
          toProjector(opening),
          openFootersRef.current,
          solvedReplicaCountsRef.current,
        ),
        isHoldingSomething: isHoldingSomething(gesture),
        heldEdgeId: heldEdgeId(gesture),
        candidateNodeId: getCandidateNode(gesture),
        heldCard: heldComponent(gesture, designStore.getState().design),
        move: undefined,
        // Read lazily rather than pushed on change: the loop asks once per
        // frame, so a predicate over the store cannot fall out of step with it
        // the way a cached flag could.
        isAnimating: () => interaction.getState().isAnimating,
      });

      return created;
    });

    /*
     * The document as the board should draw it, which mid-move is not the
     * document.
     *
     * Composed on the way out rather than at either end, and that is the one
     * thing this arrangement has to get right: a move writes nothing until it
     * lands, so anything that pushes the raw design while a gesture is running —
     * an autosave settling, an undo, a solve arriving — would snap the moved
     * cards back to their origins for a frame.
     */
    const showing = () =>
      buildMovedBoard(
        interaction.getState().gesture,
        designStore.getState().design,
        interaction.getState().snapStep,
      );

    const unsubscribeDesign = designStore.subscribe((state, previous) => {
      if (state.design === previous.design) return;
      update({ ...showing(), groupKindsById: getGroupKindsById(state.design) });
    });

    const unsubscribeInteraction = interaction.subscribe((state, previous) => {
      if (state.camera !== previous.camera) update({ camera: state.camera });
      if (state.selection !== previous.selection) {
        update({
          selectedNodeIds: state.selection.nodes,
          selectedEdgeIds: state.selection.edges,
          selectedGroupIds: state.selection.groups,
        });
      }
      if (state.hovered !== previous.hovered) update({ hovered: state.hovered });
      // The predicate reads this itself, but only when a frame is already being
      // drawn — and once paused, no frame is. Kicking one restarts the loop.
      if (state.isAnimating !== previous.isAnimating) requestRender();

      if (state.gesture === previous.gesture) return;

      const projector = toProjector(state.camera);

      update({
        marquee: marqueeRect(state.gesture),
        ...aimingState(
          state.gesture,
          designStore,
          components,
          projector,
          openFootersRef.current,
          solvedReplicaCountsRef.current,
        ),
        isHoldingSomething: isHoldingSomething(state.gesture),
        heldEdgeId: heldEdgeId(state.gesture),
        candidateNodeId: getCandidateNode(state.gesture),
        heldCard: heldComponent(state.gesture, designStore.getState().design),
        ...showing(),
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
      edgeBadges: () => edgeBadgesRef.current,
      getEdgeAnnotationIcons: () => viewRef.current?.getEdgeAnnotationIcons() ?? new Map(),
      // The badge row's length depends on it, and the pointer counts those marks.
      nodeFindings: () => nodeFindingsRef.current,
      // The footers the board draws open, so the bottom dot is hit where it is drawn.
      openFooterNodeIds: () => openFootersRef.current,
      onEdgeReleased: (at) => {
        // The edge is asking what it should reach, and the palette answers. The
        // gesture is left standing, so the dangling line stays drawn under it.
        interaction.getState().setPaletteOpen(true, at);
      },
      onBareBoardDoubleClicked: (at) => {
        interaction.getState().setPaletteOpen(true, at);
      },
      onPlaced: placeHeld,
      /*
       * N4's refusal, said where the board can say things.
       *
       * A toast rather than a mark on the held card, because the reason is a
       * sentence and the held card is already carrying the answer to "where". The
       * card stays in hand either way — the gesture does not end — so this is
       * the only thing that tells somebody why their click did nothing.
       */
      onRefused: (reason) => {
        toast.add({ description: reason, type: "warning" });
      },
    });

    // Window-scoped, because nothing on the board can hold focus — a listener
    // on the host would never fire.
    const detachKeys = attachKeyboardControls({ interaction, design: designStore, components });

    /*
     * The HOST, not the window.
     *
     * A window listener only fires when the window changes, and the board's box
     * changes for reasons that leave the window alone — the bottom panel
     * collapsing, the inspector opening. The canvas then kept the size it was
     * built at, so the grid stopped where the old edge had been and the space
     * the panel gave back stayed empty black.
     *
     * `ResizeObserver` fires on the element's own box however it changed, which
     * is the question actually being asked. It also fires once on observe,
     * which costs one no-op resize and removes the case where a board mounted
     * at the wrong size never hears anything at all.
     */
    const onResize = () => view.current?.resize();
    const watchHost = new ResizeObserver(onResize);
    watchHost.observe(host);

    return () => {
      active.current = false;
      detachControls();
      detachKeys();
      unsubscribeDesign();
      unsubscribeInteraction();
      watchHost.disconnect();
      void pending.then((created) => created.destroy());
      view.current = null;
    };
  }, [designStore, interaction, placeHeld]);

  return (
    <BoardContextMenu hostRef={hostRef}>
      <StatusBadgeTooltip hostRef={hostRef} />
      <WaitsOnTooltip hostRef={hostRef} />
      <EdgeOverlayPanel hostRef={hostRef} />
      <ScenarioPanel />
      <PlacementHint />
      <ComponentPalette onPlace={placeHeld} />
    </BoardContextMenu>
  );
}
