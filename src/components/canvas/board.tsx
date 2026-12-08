"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";

import { edgeById, nodeById } from "kzkt/design/lookup";
import { criticalPathEdges } from "kzkt/simulation/critical-path";
import { worstFindingBySubject } from "kzkt/simulation/rules/findings-pipeline";
import { toSourceNodeIds, toWriteSegmentIds } from "kzkt/simulation/workload";

import { fitCamera, zoomCamera } from "@/board/camera";
import { crowdedBy } from "@/board/clearance";
import { documentEdgeAnchors, type EndpointLookup } from "@/board/edge-anchors";
import { resolveEdgeAnchors } from "@/board/edge-anchors";
import { edgePath, flowThrough } from "@/board/edge-geometry";
import { edgeMarkList } from "@/board/edge-marks";
import {
  designWithPendingEnd,
  landingUnder,
  PENDING_EDGE,
  PENDING_TARGET,
  type PendingEnd,
  previewRoute,
} from "@/board/edge-preview";
import { candidateAnchors } from "@/board/edge-slots";
import { carriedDesign, carriedTo } from "@/board/interaction/carry-nodes";
import { attachKeyboardControls } from "@/board/interaction/keyboard-controls";
import { placeNodeCommands, spliceNodeCommands } from "@/board/interaction/place-node";
import { attachViewportControls } from "@/board/interaction/viewport-controls";
import { designBounds, resolvePositions } from "@/board/layout";
import { type EdgeSide, type ScreenRect, toScreenRect } from "@/board/picking";
import { setTargetScale } from "@/board/pointer-targets";
import { createProjector } from "@/board/projection";
import { selectNodes } from "@/board/store";
import { toast } from "@/components/ui/toast";
import {
  type BoardView,
  type BoardViewState,
  createBoardView,
  type PendingConnection,
} from "@/render/board-view";

import { BoardContextMenu } from "./board-context-menu";
import { ComponentPalette } from "./component-palette";
import { recordInsertion } from "./component-preferences";
import { useDesignStore } from "./design-provider";
import { EdgeOverlayPanel } from "./edge-panel-overlay";
import { useFindings } from "./findings-provider";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { components } from "./registry";
import { ScenarioLog } from "./scenario-log";
import { useSolution, useSolvedDesign, useSolveInput } from "./solution-provider";
import { StatusBadgeTooltip } from "./status-badge-tooltip";

import type { SnapStep } from "@/board/grid";
import type { Camera, Point, Projector } from "@/board/projection";
import type { PlacementSource } from "@/board/store";
import type { Gesture, InteractionStore } from "@/board/store";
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

/**
 * What the renderer draws as a ghost, or nothing while no component is carried.
 *
 * `isRefused` rides along because the ghost has to READ as unplaceable before
 * the click rather than after it (N4) — and the answer is the same `crowdedBy`
 * the click itself will ask, so the mark and the refusal cannot disagree.
 */
const heldComponent = (
  gesture: Gesture,
  design: Design,
): { component: string; at: Point; isRefused: boolean } | undefined =>
  gesture.kind === "node"
    ? {
        component: gesture.component,
        at: gesture.at,
        isRefused: crowdedBy(resolvePositions(design), new Map([[GHOST, gesture.at]])).length > 0,
      }
    : undefined;

/** The id the ghost is judged under, matching the one the click uses. */
const GHOST = "__placing__";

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
 * What the board SHOWS while a selection is carried, which is not what the
 * document says.
 *
 * A carry writes nothing until it lands, so the arrangement the drop would leave
 * exists only here: the design is rebuilt with the carried cards at their
 * landing and lifted above everything, and the eight readers that take positions
 * from a design — edges, group panels, edge labels, highlights — follow it
 * without knowing a gesture is running.
 *
 * `isRefused` is the same `crowdedBy` the release itself will ask, so the red
 * the user sees and the refusal they get cannot disagree.
 */
const carriedBoard = (
  gesture: Gesture,
  document: Design,
  step: SnapStep,
): Pick<BoardViewState, "design" | "carry"> => {
  if (gesture.kind !== "move") return { design: document, carry: undefined };

  const landing = carriedTo(gesture, gesture.travel, step);
  if (landing.size === 0) return { design: document, carry: undefined };

  return {
    design: carriedDesign(document, landing, step),
    carry: {
      nodeIds: new Set(landing.keys()),
      isRefused: crowdedBy(resolvePositions(document), landing).length > 0,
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
 *
 * `isHolding` rather than `isHolding` because `holding` is one of the three
 * kinds it covers, and an umbrella must not be named after one of its members —
 * which is what `isConnecting` did, silently including `reconnect`.
 */
const isHolding = (gesture: Gesture): boolean =>
  gesture.kind === "newEdge" || gesture.kind === "edgeEnd" || gesture.kind === "node";

/**
 * The edge whose own line is hidden while one of its ends is being held.
 *
 * Two gestures hold one, not one: the end follows the pointer, and then — if it
 * was let go over empty board — it follows the ghost of the node the palette
 * was asked for. Missing the second left the old connection drawn beside the
 * one being aimed, which is the thing hiding it exists to prevent.
 */
const heldEdge = (gesture: Gesture): string | undefined => {
  if (gesture.kind === "edgeEnd") return gesture.edgeId;

  return gesture.kind === "node" ? gesture.from?.repoints?.edgeId : undefined;
};

const marqueeRect = (gesture: Gesture): ScreenRect | undefined =>
  gesture.kind === "marquee" ? toScreenRect(gesture.fromScreen, gesture.toScreen) : undefined;

/**
 * What the board draws while an end is in the air: the line, and the design it
 * would leave behind.
 *
 * The rubber band starts at the port it was pulled from, not the node's centre.
 *
 * The design as the drag would leave it, while an end is over an anchor.
 *
 * **The ports either side move, not just the line.** An end leaving a side
 * re-spaces what stays behind and an end arriving re-spaces what is already
 * there — so a preview that redrew only the edge in hand showed the user a
 * card whose other edges were still where they had been, and then moved them
 * on release. Drawing the whole board from the provisional design is what makes
 * the release change nothing the user had not already seen.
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
  candidateNode: string | undefined,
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
  const world = projector.unprojectGround(toScreen);
  if (!world) return undefined;

  const landing = landingUnder(world, design, components, projector, candidateNode, pending.edgeId);
  /*
   * Over open board there is no route to preview and no side to arrive by — but
   * the SOURCE still re-spaces, because the edge being pulled is one more edge
   * leaving that side whether or not it has found a home yet. `PENDING_TARGET`
   * is what gives it somewhere to be. `edge-preview.ts`.
   */
  if (!landing)
    return {
      toWorld: world,
      provisional: designWithPendingEnd(design, components, pending),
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
  const path = previewRoute(design, components, landed);
  const arrival = pending.end === "to" ? path?.at(-1) : path?.[0];

  return {
    toWorld: landing.point ?? arrival ?? world,
    ...(landing.side === undefined ? {} : { toSide: landing.side }),
    ...(path ? { path } : {}),
    // The board draws from this while it exists, so every edge on the two cards
    // either side of the drag moves to the slot the release will give it.
    ...(path ? { provisional: designWithPendingEnd(design, components, landed) } : {}),
  };
};

const aimingState = (
  gesture: Gesture,
  design: DesignStore,
  components: ReadonlyMap<string, ComponentDefinition>,
  projector: Projector,
  /**
   * The store the gesture writes, for the card currently offering its ports.
   *
   * The store rather than the value, the way `design` is the store: the
   * candidate is HELD across moves, and a caller passing a copy is a caller
   * that can pass a stale one.
   */
  interaction: InteractionStore,
): {
  pending: PendingConnection | undefined;
  provisional: Design | undefined;
  phantom: Point | undefined;
} => {
  /*
   * Two gestures draw the same line, which is the point of the whole shape: an
   * edge pulled out of a port, and that same edge once it has been told what to
   * reach and is following the thing it will reach. The second is the first
   * with its loose end tied to a ghost.
   */
  const designDocument = design.getState().design;
  const { candidateNode } = interaction.getState();
  const positions = resolvePositions(designDocument);
  const lookup: EndpointLookup = (id) => {
    const position = positions.get(id);
    if (!position) return undefined;

    const node = nodeById(designDocument, id);
    return { position, component: node ? components.get(node.component) : undefined };
  };

  const from =
    gesture.kind === "newEdge"
      ? {
          node: gesture.fromNode,
          side: gesture.fromSide,
          // Unprojected here, because the router works in world units — the same
          // ones a committed edge is routed in.
          ...aimedAt(
            gesture.toScreen,
            designDocument,
            projector,
            {
              edgeId: undefined,
              end: "to",
              anchor: {
                node: gesture.fromNode,
                port: gesture.fromPort,
              },
            },
            candidateNode,
          ),
        }
      : // An end picked up off an existing edge draws the same line from the end
        // that stayed put — the third gesture to share this shape.
        gesture.kind === "edgeEnd"
        ? {
            node: gesture.anchorNode,
            side: gesture.anchorSide,
            ...aimedAt(
              gesture.toScreen,
              designDocument,
              projector,
              {
                edgeId: gesture.edgeId,
                end: gesture.end,
                anchor: {
                  node: gesture.anchorNode,
                  port: undefined,
                },
              },
              candidateNode,
            ),
          }
        : gesture.kind === "node" && gesture.from
          ? { node: gesture.from.node, side: gesture.from.side, toWorld: gesture.at }
          : undefined;
  if (!from?.toWorld) return { pending: undefined, provisional: undefined, phantom: undefined };

  const node = nodeById(designDocument, from.node);
  const position = positions.get(from.node);
  const component = node ? components.get(node.component) : undefined;
  if (!position || !component)
    return { pending: undefined, provisional: undefined, phantom: undefined };

  /*
   * The SLOT the pending edge takes, not the middle of the side it leaves by.
   *
   * `candidateAnchors` answered this and gives one point per side — the middle
   * — which was right while the source drew one edge per side and wrong the
   * moment it re-spaced. With three edges leaving at ±18 and 0 the line still
   * started at 0 whichever slot the pending edge had sorted into, so it came
   * out of the middle of the fan and crossed whatever was above or below it.
   *
   * The provisional design already knows: it is the one the source re-spaced
   * IN, and the pending edge is an ordinary claim there. Asking it is what
   * keeps the line, the dots and the re-spaced neighbours one answer — and it
   * is the same reason `landingUnder` stopped doing its own walk.
   */
  const provisional = "provisional" in from ? (from.provisional as Design | undefined) : undefined;
  const pulled = provisional
    ? resolveEdgeAnchors(provisional, (id) => {
        if (id === PENDING_TARGET && "phantom" in from && from.phantom)
          return { position: from.phantom, component: undefined };
        return lookup(id);
      }).get(gesture.kind === "edgeEnd" ? gesture.edgeId : PENDING_EDGE)
    : undefined;

  const stayedPut = gesture.kind === "edgeEnd" && gesture.end === "from" ? "to" : "from";
  const anchor = pulled
    ? { point: pulled[stayedPut] }
    : candidateAnchors(() => ({ position, component }), from.node).find(
        (each) => each.side === from.side,
      );

  return {
    pending: {
      fromNode: from.node,
      fromWorld: anchor?.point ?? position,
      fromSide: from.side,
      toWorld: from.toWorld,
      ...(gesture.kind === "edgeEnd" ? { heldEdge: gesture.edgeId } : {}),
      ...("toSide" in from && from.toSide ? { toSide: from.toSide } : {}),
      ...("path" in from && from.path ? { path: from.path } : {}),
    },
    provisional: "provisional" in from ? (from.provisional as Design | undefined) : undefined,
    phantom: "phantom" in from ? from.phantom : undefined,
  };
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

  // Before the board draws anything, so the first frame is already at the asked size.
  useEffect(readTargetScale, []);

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

  /**
   * A carried component becomes a node, where it was put down.
   *
   * Selected on arrival, which turns the inspector's component preview into the
   * node's own panel: same panel, same place, more detail, so committing reads
   * as a promotion rather than a context switch.
   */
  /** Which way the split edge was running where the component landed on it. */
  const flowThroughAt = (document: Design, edgeId: string, at: Point) => {
    const attachment = documentEdgeAnchors(document, components).get(edgeId);
    return attachment
      ? flowThrough(edgePath(attachment.from, attachment.to, attachment), at)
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
      const split = onto ? edgeById(document, onto) : undefined;
      const label = split ? `inserted ${component.name}` : `added ${component.name}`;
      const positions = resolvePositions(document);
      const sourceNode = from ? nodeById(document, from.node) : undefined;
      const source = sourceNode ? components.get(sourceNode.component) : undefined;

      designStore.getState().dispatch(
        {
          op: "batch",
          label,
          commands:
            split && onto
              ? spliceNodeCommands({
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
              : placeNodeCommands({
                  component,
                  nodeId,
                  edgeId: crypto.randomUUID(),
                  at,
                  from,
                  source,
                  sourceAt: from ? positions.get(from.node) : undefined,
                }),
        },
        label,
      );

      // Recorded against the SOURCE archetype, so the habit transfers: what
      // somebody usually hangs off a service is the same in every design they
      // open. `component-preferences.ts` has why it is not the node id.
      const sourceArchetype = source?.archetype;
      if (sourceArchetype) recordInsertion(sourceArchetype, componentId);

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

  const zoomRequest = useInteraction((state) => state.zoomRequest);
  useEffect(() => {
    if (zoomRequest.count === 0) return;

    const host = hostRef.current;
    if (!host) return;

    const size = { width: host.clientWidth, height: host.clientHeight };
    const middle = { x: size.width / 2, y: size.height / 2 };
    const { camera, setCamera } = interaction.getState();
    setCamera(zoomCamera(camera, size, middle, zoomRequest.ratio));
  }, [zoomRequest, interaction]);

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

    /** The camera as a projector, for the one line that needs to project. */
    const toProjector = (camera: Camera) =>
      createProjector(camera, { width: host.clientWidth, height: host.clientHeight });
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

      const opening = framed ?? camera;

      created.update({
        components: components,
        design: openingDesign,
        solution: solutionRef.current,
        camera: opening,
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
        ...aimingState(gesture, designStore, components, toProjector(opening), interaction),
        isHolding: isHolding(gesture),
        reconnecting: heldEdge(gesture),
        mode: interaction.getState().mode,
        candidateNode: interaction.getState().candidateNode,
        placing: heldComponent(gesture, designStore.getState().design),
        carry: undefined,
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
    /*
     * The document as the board should draw it, which mid-carry is not the
     * document.
     *
     * Composed on the way out rather than at either end, and that is the one
     * thing this arrangement has to get right: a carry writes nothing until it
     * lands, so anything that pushes the raw design while a gesture is running —
     * an autosave settling, an undo, a solve arriving — would snap the carried
     * cards back to their origins for a frame.
     */
    const showing = () =>
      carriedBoard(
        interaction.getState().gesture,
        designStore.getState().design,
        interaction.getState().snapStep,
      );

    const unsubscribeDesign = designStore.subscribe((state, previous) => {
      if (state.design !== previous.design) update(showing());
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

      /*
       * Its own comparison, because it is its own subject.
       *
       * `mode` rode the gesture check below for one commit and was invisible the
       * whole time: changing mode sets the gesture to the same `IDLE` constant
       * it already held, so `state.gesture === previous.gesture` was true and it
       * never reached the loop. Every control it gates simply never drew.
       */
      if (state.mode !== previous.mode) update({ mode: state.mode });
      // Its own comparison for the reason `mode` has one: it changes without
      // the gesture changing — the pointer crosses from one node's reach into
      // another's while the drag goes on being the same drag.
      if (state.candidateNode !== previous.candidateNode)
        update({ candidateNode: state.candidateNode });

      if (state.gesture === previous.gesture) return;

      const projector = toProjector(state.camera);

      update({
        marquee: marqueeRect(state.gesture),
        ...aimingState(state.gesture, designStore, components, projector, interaction),
        isHolding: isHolding(state.gesture),
        reconnecting: heldEdge(state.gesture),
        placing: heldComponent(state.gesture, designStore.getState().design),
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
      edgeMarks: () => edgeMarksRef.current,
      // The badge row's length depends on it, and the pointer counts those marks.
      nodeFindings: () => nodeFindingsRef.current,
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
       * A toast rather than a mark on the ghost, because the reason is a
       * sentence and the ghost is already carrying the answer to "where". The
       * card stays in hand either way — the gesture does not end — so this is
       * the only thing that tells somebody why their click did nothing.
       */
      onRefused: (reason) => {
        toast.add({ description: reason });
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
      <EdgeOverlayPanel hostRef={hostRef} />
      <ScenarioLog />
      <ComponentPalette onPlace={placeHeld} />
    </BoardContextMenu>
  );
}
