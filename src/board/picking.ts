import { type DetailTier, showsFigures } from "./detail-tier";
import { toDrawnAttachments } from "./drawn-attachment";
import { buildEdgeAttachments, buildEndpointLookup, type EdgeAttachment } from "./edge-attachments";
import { type EdgeBadgeKind } from "./edge-badges";
import { getSegmentHandles } from "./edge-bends";
import { getDistanceToEdge, getEdgeBadgeBounds } from "./edge-geometry";
import { type EdgeLabelIconSpot, findEdgeLabelIconAt } from "./edge-label-placement";
import { buildCandidatePortPoints, buildCandidatePorts, collectChosenPorts } from "./edge-slots";
import { buildPlacedNodes, getGroupBounds } from "./layout";
import { buildStatusBadgeGroups, toBadgeGroupCounts } from "./node-badges";
import {
  getExtentBounds,
  getSettledFooterDrop,
  getStatusBadgeGroupBounds,
  toDrawnPort,
} from "./node-frame";
import { buildStepperLayout, containsPoint } from "./node-geometry";
import { getTargetScale } from "./pointer-targets";
import { DOT_RADIUS, getOutPortName } from "./port-geometry";

import type { EdgeEndNode } from "./edge-geometry";
import type { Point, Projector, WorldRect } from "./projection";
import type { Design, EdgeSide } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Finding, NodeState } from "kzkt/simulation/output";

/**
 * Hit-testing, in world space.
 *
 * One unprojection, then geometry on the ground plane — never N projections
 * compared in screen space. Both give the same answer for a point, so the
 * reason is not correctness but where the cost sits: unprojecting is O(1) in
 * the number of nodes and projecting is O(N), and screen-space comparison
 * quietly reintroduces the perspective into every test that was supposed to be
 * about the board.
 */

/**
 * What the board is currently DRAWING per node, which the pointer has to agree with:
 * how many marks each status badge row carries, and which nodes have their stepper
 * plates revealed.
 *
 * Passed in rather than derived here, because both answers depend on the solve result and
 * `pickAt` is given a design. The caller has both, and keeping the dependency out of this
 * module is what stops a hit test needing to run the solver.
 *
 * `buildBoardShowing` below ASSEMBLES one and lives here anyway, which does not walk that back:
 * it still takes the solve result as an argument rather than reaching for it, so the
 * dependency stays inverted and the type sits beside the one function that builds it.
 */
export interface BoardShowing {
  /**
   * The size of each group in each node's badge row, worst group first.
   *
   * A count was enough while every mark was its own target. Grouped, the pointer
   * has to know where each run starts and ends — the row is not evenly spaced —
   * so it takes the same counts the renderer laid the discs out from.
   */
  badgeGroupCounts?: ReadonlyMap<string, readonly number[]>;
  /** The selected cards and the hovered one. Each offers its port dots, at every tier. */
  addressed?: ReadonlySet<string>;
  /** The cards whose replicas stepper is drawn: the addressed ones, at a tier with figures. */
  stepperNodeIds?: ReadonlySet<string>;
  /**
   * Whether an edge is in the air, so every card offers its four sides.
   *
   * **`graph-layer` draws them on the same condition, and that is the whole
   * point.** Its rule is `isHoldingSomething || isAddressed`; this had only the second
   * half, and a gesture CLEARS the hover — so while an edge was being dragged,
   * four dots were painted on every card on the board and not one of them could
   * be hit. Dots everywhere, targets nowhere: the pointer and the eye
   * disagreeing, which is the thing this type exists to stop.
   */
  isHoldingSomething?: boolean;
  /**
   * Whether a card offers its port dots at all.
   *
   * Off in Edit, where the board is read-only as geometry: a dot there cannot be
   * dragged and cannot be clicked, so offering it is the board promising
   * something it will refuse. `board-view` draws on the same reading.
   *
   * Separate from `addressed`, which also reveals the stepper plates — those go
   * on working in Edit, which is where somebody is tuning the numbers.
   */
  canOfferPorts?: boolean;
  /**
   * The one node offering its ports, while a line is in the air.
   *
   * Each node used to answer `isWithinRevealDistance` for itself, so every node the
   * pointer was near offered at once — up to three across the corpus starters,
   * and a quarter of the positions on `feed.read-path`. It is decided once now,
   * and it HOLDS: `findCandidateNodeAt` has the two thresholds and why there are
   * two. `board-view` draws on this same field.
   */
  candidateNodeId?: string;
  /**
   * The edge whose end is in the air, while one is being re-pointed.
   *
   * Its own chosen port on a card is still a dot it may land on — that is how an abandoned drag
   * puts the end back. Every other edge's chosen port on the candidate card is withheld:
   * `collectFixedPorts`.
   */
  heldEdgeId?: string;
  /**
   * The marks each edge is DRAWING, in the order they are drawn.
   *
   * The order is load-bearing rather than incidental: the row is packed, so a
   * mark's slot is its index in this list, and a hit test that saw a different
   * list from the painter would report the wrong disc rather than no disc.
   *
   * Kinds rather than findings — a hit test decides WHAT was pointed at, and
   * which finding that is belongs to whoever renders the answer. Passing
   * `Finding` here would put a rules-layer type in the geometry.
   */
  edgeBadges?: ReadonlyMap<string, readonly EdgeBadgeKind[]>;
  /**
   * Where the renderer drew the icon of each label that did not fit, in world space. Not in
   * `edgeBadges`: where a label fits depends on the text and the zoom, which only it knows.
   */
  edgeAnnotationIcons?: ReadonlyMap<string, EdgeLabelIconSpot>;
  /**
   * The edges drawing HANDLES, which is every selected one.
   *
   * Selecting an edge puts it in placement, the way choosing a component from
   * the palette puts a node in one: its two ends become things you can pick up
   * and put somewhere else, and every straight segment between them becomes a bar
   * that slides. Nothing is drawn for an unselected edge, so nothing is
   * hittable — the rule this whole type exists for.
   */
  edgeIdsWithHandles?: ReadonlySet<string>;
  /** The body row that names what each node waits on, by node id. */
  waitsOnRows?: ReadonlyMap<string, number>;
}

/**
 * What the board is drawing, assembled from the pieces the caller holds.
 *
 * `buildStatusBadgeGroups` is the same function the badges are drawn from, so the
 * shape of a row cannot drift from what is on screen — and it is the SHAPE, not
 * a count, because a grouped row is not evenly spaced.
 *
 * `addressed` is hover PLUS selection. Selection is in there because a touch
 * pointer has no hover at all, and without it the stepper plates would be
 * unreachable on a tablet. A mark hover addresses its node too, so crossing the
 * badge row does not make the node's own plates vanish under the pointer.
 */
export const buildBoardShowing = (
  selection: {
    nodes: ReadonlySet<string>;
    edges: ReadonlySet<string>;
    isHoldingSomething?: boolean;
    /** Layout only — see `BoardShowing.canOfferPorts`. */
    canOfferPorts?: boolean;
    /** The one node offering its ports — see `BoardShowing.candidateNodeId`. */
    candidateNodeId?: string;
    /** The edge being re-pointed — see `BoardShowing.heldEdgeId`. */
    heldEdgeId?: string;
  },
  hoveredNodeId: string | undefined,
  nodeStates: Readonly<Record<string, NodeState>>,
  nodeFindings: ReadonlyMap<string, Finding>,
  edgeBadges: ReadonlyMap<string, readonly EdgeBadgeKind[]>,
  /** How much the board is drawing, which decides how much is there to hit. */
  tier: DetailTier,
  waitsOnRows?: ReadonlyMap<string, number>,
  edgeAnnotationIcons?: ReadonlyMap<string, EdgeLabelIconSpot>,
): BoardShowing => {
  const addressed = new Set(selection.nodes);
  if (hoveredNodeId !== undefined) addressed.add(hoveredNodeId);

  /*
   * The cards themselves at `shape`, plus the end handles and the dots, and nothing else.
   *
   * The stepper plates and the edge badges are undrawn there, and a hit test that still
   * offered them would hand back a target for something invisible: the pointer disagreeing
   * with the eye, which is the whole reason this type is called what it is.
   *
   * An end handle survives, because it is not a FIGURE. The rest are readings the board
   * drops as it zooms out; a handle is drawn because somebody selected the edge, at every
   * tier, and it goes on being drawn while they are zoomed out looking for where to put it.
   * Leaving it out made the pointer disagree with the eye in the other direction — a mark
   * plainly on screen that could not be picked up.
   *
   * The dots of the addressed cards and a card's own badges survive for the same reason:
   * the board draws both at every tier. Without the dots, a press on one at `shape` started
   * a marquee, and the badges decide where an open footer puts the bottom dot.
   */
  const badgeGroupCounts = new Map(
    Object.entries(nodeStates).map(([id, state]) => [
      id,
      toBadgeGroupCounts(buildStatusBadgeGroups(state, nodeFindings.get(id))),
    ]),
  );

  if (!showsFigures(tier))
    return {
      edgeIdsWithHandles: selection.edges,
      badgeGroupCounts,
      addressed,
      isHoldingSomething: selection.isHoldingSomething === true,
      ...(selection.canOfferPorts === undefined ? {} : { canOfferPorts: selection.canOfferPorts }),
      ...(selection.candidateNodeId === undefined
        ? {}
        : { candidateNodeId: selection.candidateNodeId }),
      ...(selection.heldEdgeId === undefined ? {} : { heldEdgeId: selection.heldEdgeId }),
    };

  return {
    edgeIdsWithHandles: selection.edges,
    badgeGroupCounts,
    addressed,
    stepperNodeIds: addressed,
    edgeBadges,
    ...(waitsOnRows === undefined ? {} : { waitsOnRows }),
    ...(edgeAnnotationIcons === undefined ? {} : { edgeAnnotationIcons }),
    isHoldingSomething: selection.isHoldingSomething === true,
    ...(selection.canOfferPorts === undefined ? {} : { canOfferPorts: selection.canOfferPorts }),
    /*
     * The card offering its ports, which this return DROPPED and the one above kept.
     *
     * `pickInNode` offers `buildCandidatePortPoints` on the one card named here and nothing on the
     * rest, so losing the name meant no card anywhere offered a port to the pointer —
     * at every tier that draws figures, which is every tier a person works at. The
     * renderer reads the store straight, so the dots were drawn the whole time: the
     * user let go on one, the release resolved the card's FACE, and the router chose
     * the side. Reported as "it doesn't land where I hover, they only go straight".
     */
    ...(selection.candidateNodeId === undefined
      ? {}
      : { candidateNodeId: selection.candidateNodeId }),
    ...(selection.heldEdgeId === undefined ? {} : { heldEdgeId: selection.heldEdgeId }),
  };
};

export interface ScreenRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * What is under the pointer, as a union rather than an id plus a few booleans.
 *
 * A drag means something different for each of these — reposition, pull a new
 * edge, select — so the controls switch on it once instead of asking questions
 * in a row and getting the order subtly wrong.
 *
 * There was a `toggle` here, for the chevron that opened a card. Cards do not open
 * any more — the body is always up — so the kind is gone rather than kept as a
 * no-op. Two things it taught are worth not relearning: clicking anywhere on a card
 * cannot toggle anything, because a press is the start of a drag until it is not, so
 * it had to resolve on pointer UP and every nudge short of the move threshold
 * flipped a card; and a hit area that leads an animation is a real inconsistency the
 * pointer can feel.
 */
export type Hit =
  | { kind: "node"; nodeId: string }
  | { kind: "replicas"; nodeId: string; delta: -1 | 1 }
  /**
   * A GROUP in the status badge row, by its position in the row.
   *
   * The group rather than the disc, because a run of equally-bad marks is one claim
   * and hovering each in turn to read it is the cost grouping removes. An INDEX
   * rather than a level, because the row is packed — which levels a node has depends
   * on what is currently wrong with it. Whoever resolves this asks
   * `buildStatusBadgeGroups` for the same list the discs were drawn from, which is the
   * only way the two cannot disagree.
   */
  | { kind: "badgeGroup"; nodeId: string; index: number }
  /**
   * A place an edge can be dragged FROM.
   *
   * `portName` is the semantic one the document names, `side` the geometry it
   * leaves by. Both, because they answer different questions and the second is
   * new: every component declares at most one port per direction, so `portName` can
   * only ever be "the out port", while the SIDE is a real choice the drag makes
   * and the route remembers.
   */
  | {
      kind: "port";
      nodeId: string;
      /**
       * The component's own name for the port an edge would LEAVE by, where it declares
       * one.
       *
       * Optional, because the four datastores declare no `out` at all and a drop on one
       * still has to land on the dot it was aimed at. It gated the whole hit until
       * 2026-09-09: `getOutPortName` returning nothing meant no port hit, so a card with no
       * out port drew five dots per side that could not be hit, and every drop on one
       * resolved to the card's face — the side and the port both discarded.
       *
       * That is `ports` gating the geometry, which `getOutPortName` itself says it must not
       * do. What genuinely needs a name is starting a drag FROM a port, and that reads
       * this and checks it.
       */
      portName?: string;
      side: EdgeSide;
      /**
       * WHICH port on that side, where the card was offering more than one.
       *
       * Set only while an edge is in the air, because that is the only time a card draws
       * a dot per port. At rest it draws one per side meaning "this side, you choose",
       * and a drop there names no slot — which is what keeps an ordinary re-point from
       * fixing something nobody asked to fix.
       */
      slot?: number;
      /**
       * Where the anchor it matched actually is, in world coordinates.
       *
       * Carried so a caller drawing the drop does not have to re-derive it —
       * and re-deriving it is not a style question here. Which candidates a card
       * offers depends on whether an edge is in the air; a caller that guessed
       * would sometimes measure against a different set from the one that
       * produced this hit, which is exactly the drift that put the preview line
       * on one anchor and the release on none.
       */
      at: Point;
    }
  /**
   * A disc on an edge's curve: its worst finding, or its mode.
   *
   * A KIND rather than an index, unlike a node's badge row. That row is packed,
   * so which fault the third disc shows depends on what is wrong; an edge's
   * marks sit at fixed points on the curve and each means one thing, so naming
   * them is both simpler and stable.
   */
  | { kind: "edgeBadge"; edgeId: string; badge: EdgeBadgeKind | "label" }
  | { kind: "edge"; edgeId: string }
  /**
   * One end of an edge in placement, which can be picked up and put on another
   * node.
   *
   * Checked BEFORE the nodes, which is the one place the pointer deliberately
   * prefers something over a card. A handle sits ON its card's boundary, so a
   * node that won would make it unreachable — and it is only ever drawn for a
   * selected edge, so what is being preferred is a small target the user
   * asked for.
   */
  | { kind: "edgeEnd"; edgeId: string; end: "from" | "to" }
  /**
   * A straight segment of an edge in placement, which can be slid sideways.
   *
   * Its position among the segments the edge offers rather than what a drag writes:
   * `getSegmentHandles` answers that from the route as it stands, and the route
   * changes under the first frame of the drag. The gesture asks it once and then
   * holds the two entries it got — see `withMovedSegment`.
   *
   * Checked before the nodes for the same reason an end is, and AFTER the ends:
   * a segment's middle can fall near an endpoint on a short edge, and the end is the
   * one with somewhere else to go.
   */
  | {
      kind: "edgeSegment";
      edgeId: string;
      segmentIndex: number;
      /**
       * Which way the segment lies, and so which way a drag moves it.
       *
       * On the hit rather than looked up again by whoever needs it: the picker
       * held the handle to decide this was a hit at all, and both readers — the
       * cursor the pointer takes and the gesture a press starts — would
       * otherwise re-resolve the same route to ask it the same question.
       */
      isHorizontal: boolean;
    }
  /**
   * A group's own region, away from any node or edge — groups draw BEHIND
   * everything else, so this is the last thing checked, not the first.
   */
  | { kind: "group"; groupId: string };

/**
 * The node a hit is ON, or nothing for the two kinds that name an edge.
 *
 * Written as one definition because it was four inline `kind !== "edge"` checks,
 * and every one of them became wrong the moment a second edge-shaped hit
 * existed: `edgeBadge` carries an `edgeId`, so "not an edge" stopped meaning
 * "has a `nodeId`". The compiler caught all four, which is the argument for the
 * union being spelled out rather than a `kind` plus an optional id — and the
 * argument for asking the question here once.
 *
 * `getHoveredNodeId` is the same question about a `Hovered` and stays separate:
 * that one deliberately answers YES for a badge, because hovering a mark
 * addresses its node, and a hit on a mark is a click on the mark.
 */
export const getHitNodeId = (hit: Hit | undefined): string | undefined => {
  if (!hit) return undefined;

  switch (hit.kind) {
    case "node":
    case "replicas":
    case "badgeGroup":
    case "port":
      return hit.nodeId;
    case "edge":
    case "edgeBadge":
    case "edgeEnd":
    case "edgeSegment":
    case "group":
      return undefined;
    default: {
      const exhaustive: never = hit;
      return exhaustive;
    }
  }
};

/**
 * Ports, then the body — the order they sit in on the face. The pointer has to
 * agree with the eye about what is on top.
 */
const pickInNode = (
  nodeId: string,
  position: Point,
  component: ComponentDefinition | undefined,
  world: Point,
  /** The row this node's band is drawing, so only drawn runs are hittable. */
  badgeGroupCounts: readonly number[],
  /**
   * Whether this node's stepper is drawn: hovered or selected, AND running a
   * fixed fleet.
   *
   * An autoscaled node's count is a reading like every other row, because the
   * number on the card is what the solver ran and the stepper would set the
   * FLOOR — two different numbers, one of them invisible. The card's own rule
   * is that exactly one row is a control; a stepper that moved a number the
   * card does not show would break it in the direction that misleads.
   */
  isStepperShown: boolean,
  /** The sides this node offers a drag from, which is what it draws. */
  candidates: readonly { side: EdgeSide; point: Point; slot?: number }[],
  /** How far from an anchor's centre still counts, in world units. */
  hitRadius: number,
): Hit | undefined => {
  /*
   * The CANDIDATE sides, which is what the card draws, and the port NAME from
   * the registry — two different questions that used to come from one function.
   * Where the drag starts is geometry; what the new edge records having left by
   * is the component's own vocabulary.
   */
  const port = getOutPortName(component);
  const footerDrop = getSettledFooterDrop(badgeGroupCounts);
  const drawnCandidates = candidates.map((each) => toDrawnPort(each, footerDrop));
  const candidate = findNearestCandidatePort(drawnCandidates, world, hitRadius);
  if (candidate) {
    return {
      kind: "port",
      nodeId,
      ...(port === undefined ? {} : { portName: port }),
      side: candidate.side,
      ...(candidate.slot === undefined ? {} : { slot: candidate.slot }),
      at: candidate.point,
    };
  }

  /*
   * The plates, and only while they are DRAWN.
   *
   * `graph-layer` gates on the same condition. Ungated, the plates sit inside the card's
   * first row whether or not anything is showing there, so a tap on a touch screen —
   * where there is no hover at all — would step the count with no control in sight.
   */
  if (isStepperShown) {
    const stepper = buildStepperLayout(position);
    if (containsPoint(stepper.minus, world)) return { kind: "replicas", nodeId, delta: -1 };
    if (containsPoint(stepper.plus, world)) return { kind: "replicas", nodeId, delta: 1 };
  }

  // The GROUP is the target, not the disc. Three reds are one claim about the
  // node, so pointing at any of them answers for all three.
  const group = badgeGroupCounts.findIndex((_, index) =>
    containsPoint(getStatusBadgeGroupBounds(position, badgeGroupCounts, index), world),
  );
  if (group !== -1) return { kind: "badgeGroup", nodeId, index: group };

  // The label counts as the node, so clicking a name selects it rather than falling
  // through to the board.
  if (containsPoint(getExtentBounds(position), world)) return { kind: "node", nodeId };

  return undefined;
};

/**
 * What the pointer is over, or undefined.
 *
 * Overlaps resolve to whatever is DRAWN ON TOP, which is the rule that matters
 * — picking and painting disagreeing means clicking the visible node hits the
 * one behind it.
 *
 * Under the pitched camera that was "nearest the camera", and depth decided it.
 * Square-on, every ground point shares one depth, so depth decides nothing and
 * the tie-break IS the rule. `buildPlacedNodes` orders by layer and then by document
 * position, the painter walks that same list, and the last one lands on top.
 * This takes the last on a tie to match.
 *
 * Sharing one list is what makes that structural rather than a promise: a node
 * brought to the front moves in both, because there is only one order.
 *
 * Found by a test rather than by reasoning: with `<=` the incumbent survived a
 * tie, so picking returned the FIRST node while painting put the last on top —
 * exactly the disagreement this comment has always warned about, introduced by
 * the very change that made depth uniform.
 */
export function pickAt(
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  projector: Projector,
  screenPoint: Point,
  showing: BoardShowing = {},
): Hit | undefined {
  const world = projector.unproject(screenPoint);
  if (!world) return undefined;

  /*
   * Resolved BEFORE the node loop, because the candidate sides a card offers
   * depend on which sides its edges already receive on — a whole-design answer.
   * It used to sit below, with the edge hit tests that were its only readers,
   * and moving the first reader above it turned every `pointermove` into a
   * temporal-dead-zone throw.
   */
  const placedAttachments = buildEdgeAttachments(design, components);
  const attachments = toDrawnAttachments(design, placedAttachments, (nodeId) =>
    getSettledFooterDrop(showing.badgeGroupCounts?.get(nodeId)),
  );
  const getEndpoint = buildEndpointLookup(design, components);

  const grabbedEnd = findEdgeEndAt(world, showing.edgeIdsWithHandles, attachments, projector);
  if (grabbedEnd) return grabbedEnd;

  const grabbedSegmentHandle = findSegmentHandleAt(
    design,
    world,
    showing.edgeIdsWithHandles,
    attachments,
    projector,
  );
  if (grabbedSegmentHandle) return grabbedSegmentHandle;

  /*
   * Off every face, a dot that starts an edge takes the larger start target. On a face, the dot
   * keeps the hit radius it had, so a press by a card's rim still moves the card.
   */
  const isOnCard = buildPlacedNodes(design).some(({ position }) =>
    containsPoint(getExtentBounds(position), world),
  );
  const portHitRadius = isOnCard
    ? getCandidateHitRadius(projector, world)
    : getPortHitRadius(projector, world);

  const nearestNode = buildPlacedNodes(design).reduce<Hit | undefined>(
    (nearest, { node, position }) => {
      const hit = pickInNode(
        node.id,
        position,
        components.get(node.componentId),
        world,
        showing.badgeGroupCounts?.get(node.id) ?? [],
        (showing.stepperNodeIds?.has(node.id) ?? false) && node.autoscale === undefined,
        /*
         * What `graph-layer` draws, on its own condition. While an edge is in
         * the air a card offers every port it WOULD have — the ones it carries
         * plus the one being offered — because that is the arrangement the drop
         * produces. Merely hovered, it offers one per side: the question then is
         * which side to pull FROM, and a side has one answer to that.
         */
        showing.canOfferPorts === false
          ? []
          : showing.isHoldingSomething === true && showing.candidateNodeId === node.id
            ? buildCandidatePortPoints(
                getEndpoint,
                node.id,
                world,
                collectChosenPorts(design, node.id, showing.heldEdgeId),
              )
            : showing.addressed?.has(node.id) === true
              ? buildCandidatePorts(getEndpoint, node.id)
              : [],
        showing.isHoldingSomething === true
          ? getCandidateHitRadius(projector, world)
          : portHitRadius,
      );
      // The later node is drawn on top, so it wins the overlap.
      return hit ?? nearest;
    },
    undefined,
  );

  // Nodes are drawn over edges, so they win the pointer over them too.
  if (nearestNode) return nearestNode;

  const approachedDot = findApproachedPort(
    design,
    components,
    getEndpoint,
    world,
    getPortHitRadius(projector, world),
    showing,
  );
  if (approachedDot) return approachedDot;

  // A disc is drawn ON the line, so it takes the pointer from it. Without this
  // a mark would be unhoverable everywhere except its outer rim, since the
  // line's own tolerance is more than twice the disc's radius.
  const iconEdgeId = findEdgeLabelIconAt(world, showing.edgeAnnotationIcons);

  return (
    (iconEdgeId === undefined
      ? undefined
      : ({ kind: "edgeBadge", edgeId: iconEdgeId, badge: "label" } as const)) ??
    findEdgeBadgeAt(design, world, showing.edgeBadges, placedAttachments) ??
    findNearestEdge(design, projector, world, attachments) ??
    findGroupAt(design, world)
  );
}

/**
 * The dot of a card that is not addressed, when the pointer is within the dot's target.
 *
 * A dot sits on the card's rim, so a pointer that comes from outside the card reaches the dot's
 * target before it is over the card. Without this the card is not hovered there, so it offers
 * no dot, and a press starts a marquee. The hit makes the card the hovered one, so the dot shows
 * as the pointer comes near, and a press there starts an edge.
 *
 * Only where the board draws dots for a hovered card: in Layout, and with no line in the air,
 * which offers its own dots.
 */
const findApproachedPort = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  getEndpoint: (nodeId: string) => EdgeEndNode | undefined,
  world: Point,
  hitRadius: number,
  showing: BoardShowing,
): Hit | undefined => {
  const { addressed } = showing;
  const isOfferingHoverDots =
    addressed !== undefined &&
    showing.canOfferPorts !== false &&
    showing.isHoldingSomething !== true;
  if (!isOfferingHoverDots) return undefined;

  const dots = buildPlacedNodes(design)
    .filter(({ node }) => !addressed.has(node.id))
    .flatMap(({ node }) =>
      buildCandidatePorts(getEndpoint, node.id).map((candidatePort) => ({
        ...toDrawnPort(candidatePort, getSettledFooterDrop(showing.badgeGroupCounts?.get(node.id))),
        node,
      })),
    );
  const dot = findNearestCandidatePort(dots, world, hitRadius);
  if (!dot) return undefined;

  const port = getOutPortName(components.get(dot.node.componentId));
  return {
    kind: "port",
    nodeId: dot.node.id,
    ...(port === undefined ? {} : { portName: port }),
    side: dot.side,
    at: dot.point,
  };
};

/** Which way a panel about an edge opens. */
export type PanelSide = "top" | "bottom" | "left" | "right";

/** A candidate anchor's hit box. Generous, the way a port's always was. */
/**
 * The candidate side a point is on, if any — geometry, with no port in it.
 *
 * Split out because a DROP asks a different question from a drag's start. To
 * begin a connection a node needs somewhere for traffic to leave, so `pickInNode`
 * pairs this with an out port and offers nothing without one. To land an edge's
 * end on a side, the port is irrelevant: a store has no `out` and its four
 * anchors are still the four places an edge can arrive.
 *
 * One implementation, so the dot the eye sees and the target the pointer takes
 * cannot drift apart — which is the whole job of this file.
 *
 * **Nearest, not first.** It took whichever candidate came first in the list,
 * which is document order — so where two reaches overlap, the winner was decided
 * by which edge happened to be declared earlier rather than by where the pointer
 * is. draw.io's `mxConstraintHandler` ranks by squared distance for the same
 * reason, and it is the only ranking that can be drawn honestly: a highlight on
 * the chosen dot has to be able to say WHY that one.
 */
/**
 * Generic over the candidate, so a dot that knows which PORT it is keeps saying so.
 *
 * `buildCandidatePortPoints` tags each dot with the slot a file would name it by, and the release
 * writes that down — but only if it survives the walk that picks the nearest. Returning
 * the candidate itself rather than a rebuilt pair is what carries it.
 */
export const findNearestCandidatePort = <T extends { side: EdgeSide; point: Point }>(
  candidates: readonly T[],
  world: Point,
  hitRadius: number,
): T | undefined =>
  candidates
    .filter((candidatePort) =>
      containsPoint(buildCandidateBounds(candidatePort.point, hitRadius), world),
    )
    .reduce<T | undefined>((nearest, candidatePort) => {
      if (!nearest) return candidatePort;

      const getDistanceToPointer = (at: Point) => Math.hypot(at.x - world.x, at.y - world.y);
      return getDistanceToPointer(candidatePort.point) < getDistanceToPointer(nearest.point)
        ? candidatePort
        : nearest;
    }, undefined);

/**
 * How far from an anchor a drop still counts, in world units at that point.
 *
 * `DOT_RADIUS` is a WORLD size and the dot is drawn at `DOT_RADIUS * scale`
 * floored at two pixels — so on a board framed at 0.3 the mark is about five
 * pixels across and its target was the same, which is a thing you aim at rather
 * than a thing you hit. Floored at the drawn radius so nothing shrinks: this
 * only ever makes a small mark easier to land on, never a large one sloppier.
 */
const CANDIDATE_HIT_RADIUS_PX = 11;

export const getCandidateHitRadius = (projector: Projector, world: Point): number =>
  Math.max(DOT_RADIUS, CANDIDATE_HIT_RADIUS_PX / projector.getScaleAt(world)) * getTargetScale();

/** Half the target of a dot that starts an edge, in screen pixels: a 32 px square. */
const PORT_HIT_RADIUS_PX = 16;

/** How far from a dot a press still starts an edge, in world units at that point. */
export const getPortHitRadius = (projector: Projector, world: Point): number =>
  Math.max(DOT_RADIUS, PORT_HIT_RADIUS_PX / projector.getScaleAt(world)) * getTargetScale();

const buildCandidateBounds = (point: Point, hitRadius: number): WorldRect => ({
  minX: point.x - hitRadius,
  maxX: point.x + hitRadius,
  minY: point.y - hitRadius,
  maxY: point.y + hitRadius,
});

/**
 * A group's own region, checked last of all — groups draw BEHIND everything
 * else on the board, so a node or edge anywhere near one still wins the
 * pointer over it, the same reading `pickAt`'s own doc comment gives every
 * other overlap.
 *
 * First match wins when two groups' regions overlap — a nested group's bounds
 * sit inside its parent's, so this favours whichever was declared first
 * rather than the more specific one. Nesting stays an open question this
 * phase does not resolve (Phase 6); pick-priority among nested
 * groups is part of that, not decided here either.
 */
/**
 * How far from an end handle the pointer may be and still take it, in SCREEN
 * pixels.
 *
 * Screen rather than world, because the handle is drawn at a fixed screen size:
 * a world tolerance shrinks with the zoom while the disc does not, so at half
 * scale the drawn mark is bigger than the thing you can hit — the pointer
 * disagreeing with the eye, which is what `BoardShowing` exists to prevent.
 * A little larger than the drawn radius, which is the usual courtesy for a
 * small round target.
 */
const END_HANDLE_HIT_RADIUS_PX = 10;

/**
 * One end of an edge in placement, if the pointer is on it.
 *
 * Only for edges DRAWING a handle, which is the rule the whole `BoardShowing`
 * type exists for: an unselected edge draws none, so none is hittable.
 */
const findEdgeEndAt = (
  world: Point,
  placing: ReadonlySet<string> | undefined,
  attachments: ReadonlyMap<string, EdgeAttachment>,
  projector: Projector,
): Hit | undefined => {
  if (!placing || placing.size === 0) return undefined;

  const isNear = (at: Point): boolean =>
    Math.hypot(at.x - world.x, at.y - world.y) <=
    (END_HANDLE_HIT_RADIUS_PX / projector.getScaleAt(at)) * getTargetScale();

  return [...placing].reduce<Hit | undefined>((found, edgeId) => {
    if (found) return found;

    const attachment = attachments.get(edgeId);
    if (!attachment) return undefined;
    if (isNear(attachment.from)) return { kind: "edgeEnd", edgeId, end: "from" };
    if (isNear(attachment.to)) return { kind: "edgeEnd", edgeId, end: "to" };
    return undefined;
  }, undefined);
};

/**
 * A segment of an edge in placement, if the pointer is on its handle.
 *
 * The same screen-space hit radius an end handle takes, for the same reason, and more
 * of it than the smaller mark is drawn at — this is the finer of the two
 * controls and gains the most from being forgiving.
 */
const findSegmentHandleAt = (
  design: Design,
  world: Point,
  selected: ReadonlySet<string> | undefined,
  attachments: ReadonlyMap<string, EdgeAttachment>,
  projector: Projector,
): Hit | undefined => {
  for (const edgeId of selected ?? []) {
    const attachment = attachments.get(edgeId);
    if (!attachment) continue;

    const handles = getSegmentHandles(
      attachment,
      design.routes?.[edgeId]?.waypoints ?? [],
      projector,
    );
    const segmentIndex = handles.findIndex(
      ({ at }) =>
        Math.hypot(at.x - world.x, at.y - world.y) <=
        (END_HANDLE_HIT_RADIUS_PX / projector.getScaleAt(at)) * getTargetScale(),
    );

    const grabbed = handles[segmentIndex];
    if (grabbed)
      return {
        kind: "edgeSegment",
        edgeId,
        segmentIndex,
        isHorizontal: grabbed.isHorizontal,
      };
  }

  return undefined;
};

const findGroupAt = (design: Design, world: Point): Hit | undefined => {
  const hit = (design.groups ?? []).find((group) => {
    const bounds = getGroupBounds(design, group);
    return bounds ? containsPoint(bounds, world) : false;
  });

  return hit ? { kind: "group", groupId: hit.id } : undefined;
};

/**
 * The endpoints an edge is drawn between, and which sides it leaves and enters.
 *
 * Resolved for the WHOLE design rather than one edge, because a side depends on
 * where the other node is and a slot depends on which other edges chose that
 * side. Asked one edge at a time, every edge on a side would land on the same
 * point — see `resolveEdgeAttachments`.
 */
const toLine = (attachment: EdgeAttachment | undefined): [Point, Point] | undefined =>
  attachment ? [attachment.from, attachment.to] : undefined;

/**
 * A disc on an edge under the pointer, and only where one is drawn.
 *
 * Gated on the list the RENDERER used, for the reason the stepper plates are
 * gated on being addressed: a control nobody can see must be a control nobody
 * can hit. Ungated, a row of phantom slots on every edge would swallow the
 * pointer from the line and report marks that are not there.
 *
 * Taking the list rather than re-deriving it is what makes the packing safe.
 * Slot 2 only means the third mark if both sides agree on the first two, and
 * two modules each assembling that list from findings, `edge.mode` and traffic
 * would agree right up until one of them changed.
 */
const findEdgeBadgeAt = (
  design: Design,
  world: Point,
  edgeBadges: ReadonlyMap<string, readonly EdgeBadgeKind[]> | undefined,
  attachments: Map<string, EdgeAttachment>,
): Hit | undefined => {
  if (!edgeBadges || edgeBadges.size === 0) return undefined;

  return design.edges.reduce<Hit | undefined>((found, edge) => {
    if (found) return found;

    const kinds = edgeBadges.get(edge.id) ?? [];
    if (kinds.length === 0) return undefined;

    const line = toLine(attachments.get(edge.id));
    if (!line) return undefined;

    const index = kinds.findIndex((_, badgeIndex) =>
      containsPoint(getEdgeBadgeBounds(...line, badgeIndex), world),
    );
    const badge = kinds[index];

    return badge ? { kind: "edgeBadge", edgeId: edge.id, badge } : undefined;
  }, undefined);
};

/** How far from an edge a pointer still hits it, in screen pixels at every zoom. */
const EDGE_HIT_RADIUS_PX = 24;

/** The same tolerance in world units at that point, which is what the distance is measured in. */
const getEdgeHitRadius = (projector: Projector, world: Point): number =>
  (EDGE_HIT_RADIUS_PX / projector.getScaleAt(world)) * getTargetScale();

/**
 * The edge running closest to a world point, within a tolerance that is the same on the screen at
 * every zoom.
 *
 * Generous because an edge is a thin curve on a receding plane, and asking
 * someone to hit it exactly at the far end of the board is asking them to zoom
 * in first.
 */
const findNearestEdge = (
  design: Design,
  projector: Projector,
  world: Point,
  attachments: Map<string, EdgeAttachment>,
): Hit | undefined => {
  const hitRadius = getEdgeHitRadius(projector, world);
  const closest = design.edges.reduce<{ edgeId: string; distance: number } | undefined>(
    (nearest, edge) => {
      const line = toLine(attachments.get(edge.id));
      if (!line) return nearest;

      // The ATTACHMENT, not two sides rebuilt from it: `waypoints` is part of the
      // shape, so a hit test given only the sides walks a path the router
      // already moved off the cards.
      const distance = getDistanceToEdge(...line, world, attachments.get(edge.id));
      if (distance > hitRadius) return nearest;

      return nearest && nearest.distance <= distance ? nearest : { edgeId: edge.id, distance };
    },
    undefined,
  );

  return closest ? { kind: "edge", edgeId: closest.edgeId } : undefined;
};

/**
 * The four ground points a screen rectangle covers — a trapezoid, not a
 * rectangle, which is the whole reason this is done in world space.
 *
 * Under the pitched camera a marquee dragged off the top of the screen reached
 * above the vanishing line, where no ground point existed, and the corners had
 * to be clamped to just below the horizon or the gesture silently selected
 * nothing. Square-on there is no vanishing line: every screen point maps to a
 * ground point, so the four corners go through unmodified.
 */
const buildWorldQuad = (projector: Projector, rect: ScreenRect): Point[] => {
  const corners: Point[] = [
    { x: rect.minX, y: rect.minY },
    { x: rect.maxX, y: rect.minY },
    { x: rect.maxX, y: rect.maxY },
    { x: rect.minX, y: rect.maxY },
  ];

  return corners
    .map((corner) => projector.unproject(corner))
    .filter((point): point is Point => point !== null);
};

/**
 * Winding-agnostic point-in-convex-polygon. The ground quad's orientation
 * flips with pitch and yaw, so testing for one sign would select correctly
 * from one camera and select nothing from another.
 */
const isInsideConvex = (polygon: readonly Point[], point: Point): boolean => {
  const crosses = polygon.map((corner, index) => {
    const next = polygon[(index + 1) % polygon.length] ?? corner;
    return (next.x - corner.x) * (point.y - corner.y) - (next.y - corner.y) * (point.x - corner.x);
  });

  return crosses.every((cross) => cross >= 0) || crosses.every((cross) => cross <= 0);
};

/**
 * Nodes whose centre falls inside a marquee.
 *
 * Centre-in-quad rather than footprint-intersects-quad: predictable, easy to
 * explain, and one rule rather than four edge cases. The cost is that grazing
 * a node's edge does not select it — worth revisiting once there is something
 * on the board to have an opinion about.
 */
export function findNodesInScreenRect(
  design: Design,
  projector: Projector,
  rect: ScreenRect,
): string[] {
  const quad = buildWorldQuad(projector, rect);
  if (quad.length !== 4) return [];

  return buildPlacedNodes(design)
    .filter(({ position }) => isInsideConvex(quad, position))
    .map(({ node }) => node.id);
}

export const toScreenRect = (from: Point, to: Point): ScreenRect => ({
  minX: Math.min(from.x, to.x),
  maxX: Math.max(from.x, to.x),
  minY: Math.min(from.y, to.y),
  maxY: Math.max(from.y, to.y),
});
