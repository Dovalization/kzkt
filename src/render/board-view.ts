import { Application, Container, Graphics } from "pixi.js";

import { drawsFigures, toDetailTier } from "@/board/detail-tier";
import { EDGE_BADGE_RADIUS } from "@/board/edge-geometry";
import { candidateAnchors, candidateSlots, offersPorts } from "@/board/edge-slots";
import { type Hovered, hoveredNodeId } from "@/board/hovered";
import { selectionBounds } from "@/board/layout";
import { statusBadgeGroups } from "@/board/node-badges";
import { bodyRows } from "@/board/node-figures";
import {
  STATUS_BADGE_GLYPH_RATIO,
  STATUS_BADGE_RADIUS,
  statusBadgeCentre,
  TYPE_ICON_RADIUS,
  typeIconCentre,
} from "@/board/node-frame";
import { BODY_GLYPH_RADIUS, cardBodyLayout } from "@/board/node-geometry";
import { type ScreenRect } from "@/board/picking";
import { PORT_RADIUS } from "@/board/port-geometry";
import { type Camera, createProjector, DEFAULT_CAMERA } from "@/board/projection";

import { easeOutBack } from "./animation/easing";
import { renderBoard } from "./board-layer";
import { type EdgeLabel, renderEdgeLabels } from "./edge-labels";
import { edgeBadges, renderEdges } from "./edge-layer";
import {
  type NodeStage,
  type PendingConnection,
  PORT_HOVER_GROWTH,
  type RenderableNode,
  renderableNodes,
  renderNodes,
  renderOverlay,
  renderPortDots,
  renderReplicaStacks,
} from "./graph-layer";
import { highlightedNodeIds, renderGroups } from "./group-layer";
import { type NodeLabels, renderLabels } from "./node-labels";
import { themeColour, waitForTheme } from "./theme";
import {
  asyncIcon,
  awaitedIcon,
  findingIcon,
  growIcon,
  type PooledIcon,
  renderIcons,
  rowIcon,
  statusBadgeIcon,
  typeIconResolver,
} from "./type-icons";

import type { EdgeEndpoint } from "@/board/edge-geometry";
import type { EdgeMarkKind } from "@/board/edge-marks";
import type { EdgeSide } from "@/board/picking";
import type { Point, Projector } from "@/board/projection";
import type { BoardMode } from "@/board/store";
import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Finding, SolveResult } from "kzkt/simulation/output";

/**
 * The canvas lifecycle and the frame loop.
 *
 * How things look lives in the layer modules; this file owns the Pixi
 * application, the render-on-demand loop, and the handle the rest of the app
 * drives it through. Nothing here reads a store — the seam is one-way, which is
 * what keeps `render/` drivable from a fixture.
 *
 * Named for the board rather than the design because `Design` already means the
 * document, everywhere. When this interface was also called `Design` every
 * importer had to alias one of the two, which is a naming problem wearing an
 * import alias.
 */

export { type PendingConnection } from "./graph-layer";

/** Shared, because a fresh `Map` per frame would evict every pooled disc. */
const EMPTY_EDGE_MARKS: ReadonlyMap<string, readonly EdgeMarkKind[]> = new Map();

/**
 * Everything the board draws from — pushed in, never read from a store. That
 * direction is what lets `render/` be driven from a fixture with no React, no
 * stores and no `solve()` call.
 *
 * One state object with one setter rather than a setter per field. Eleven
 * setters each assigning one property and scheduling a frame meant every new
 * piece of renderable state came with a method to write, a call to remember at
 * creation, and a subscription arm — and forgetting any of the three showed up
 * as a stale pixel rather than a type error.
 */
export interface BoardViewState {
  camera: Camera;
  /** The document to draw. Absent until the first push. */
  design: Design | undefined;
  /**
   * The solver's answer, for status colour, the utilisation bars and the flow
   * rate on each edge. Absent before the first solve — the renderer never
   * calls `solve()` itself, so a fixture can draw a saturated board without one.
   */
  solution: SolveResult | undefined;
  /** The registry, for labels and port positions. Handed in, never loaded here. */
  components: ReadonlyMap<string, ComponentDefinition>;
  selection: ReadonlySet<string>;
  /** Kept apart from `selection` because the inspector treats edges differently. */
  selectedEdges: ReadonlySet<string>;
  /** Kept apart from `selection` for the same reason `selectedEdges` is. */
  selectedGroups: ReadonlySet<string>;
  /**
   * The worst finding naming each edge, keyed by edge id. Empty until the first
   * solve, and empty for a design nothing fired on.
   *
   * Already reduced to one per edge, and already ranked, because `render/` must
   * not hold a second opinion about which finding matters most — `byRank` is
   * the only ordering, and it lives beside the rules that produced it. Same
   * direction `writeSegmentIds` goes in: the layer that owns the document resolves
   * it, the renderer draws what it is handed.
   */
  edgeFindings: ReadonlyMap<string, Finding>;
  /**
   * The marks each edge draws, in row order — the same map the hit test is given.
   *
   * Resolved before it crosses this seam, like `writeSegmentIds` and `edgeFindings`.
   * Two lists would be two packings, and slot 2 only means the third mark if the
   * painter and the pointer agree about the first two.
   */
  edgeMarks: ReadonlyMap<string, readonly EdgeMarkKind[]>;
  /**
   * The worst finding naming each NODE, for its badge row.
   *
   * The finding itself rather than a flag, because the badge carries its title
   * and its message into the hover — `statusBadges` folds it into the same
   * `StatusBadge` shape the faults use, so the tooltip needed no branch at all.
   */
  nodeFindings: ReadonlyMap<string, Finding>;
  /**
   * The chain the system's p99 waits on, as edge ids.
   *
   * Walked from the workload's sources rather than read off `setsCallerWait`
   * directly — that flag is per CALLER, so every node with a sync child carries
   * one and the raw set is a spanning forest. `simulation/critical-path.ts` says why
   * the distinction matters. Resolved before it crosses this seam, like
   * `writeSegmentIds`: the renderer draws what it is handed.
   */
  criticalEdges: ReadonlySet<string>;
  /**
   * Which traffic segments are writes, for the colour of an edge's flow.
   *
   * The resolved set rather than the workload, so `render/` stays ignorant of
   * what a `WorkloadInput` is — and so the mapping from `TrafficSegment.kind` to
   * a set of ids is made once, in the layer that owns the document.
   */
  writeSegmentIds: ReadonlySet<string>;
  /**
   * Nodes somebody ELSE is editing, keyed by node id. Resolved upstream, and
   * never containing this client's own holds — you are not shown to yourself.
   */
  /** What the pointer is over. Brings this node's ports up to full brightness. */
  hovered: Hovered | undefined;
  /** Screen-space, and absent when no marquee is being dragged. */
  marquee: ScreenRect | undefined;
  /** The rubber-band line while an edge is being pulled from a port. */
  pending: PendingConnection | undefined;
  /**
   * The design as the drag would leave it, while an end is over an anchor.
   *
   * **Everything is drawn from this, not just the edge in hand.** An end leaving
   * a side re-spaces what stays behind and an end arriving re-spaces what is
   * already there — so a preview that moved only the dragged line showed cards
   * whose other edges were still where they had been, and then moved them on
   * release. Absent whenever the end is not over an anchor, where there is
   * nothing to resolve against.
   *
   * Render-only: `edge-preview` builds it as a scratch copy and nothing
   * dispatches it.
   */
  aimed: Design | undefined;
  /**
   * Whether an END is in the air, as opposed to a node being positioned.
   *
   * Separate from `pending`, which is also set while a chosen component follows
   * the pointer — there the click PLACES the node, so offering a card's ports as
   * targets would take that click. This is the question the ports are actually
   * about: is something looking for a side to land on.
   */
  isAiming: boolean;
  /** The edge whose end is being held, whose own line is not drawn. */
  reconnecting: string | undefined;
  /** Layout or Edit. In Edit the board is read-only as geometry — `docs/UI.md` §6. */
  mode: BoardMode;
  /**
   * A component being carried, drawn where it would land.
   *
   * The REAL face at reduced alpha rather than a placeholder: the card is
   * 192×120 and carries five figures, and half the reason to position one by
   * hand is to not overlap something. A name plate would be more work to draw
   * and would say less about the footprint being committed to.
   */
  placing: { component: string; at: Point } | undefined;
  /**
   * Governs the two render modes. While this returns false the loop runs
   * strictly on demand with the ticker stopped; while it returns true the loop
   * re-arms itself every frame. Editing is the former, a running simulation the
   * latter. A predicate rather than a flag, so the loop asks once per frame and
   * cannot fall out of step with the store the way a cached boolean could.
   */
  isAnimating: () => boolean;
}

export interface BoardView {
  /** Applies a patch and schedules a frame. Absent keys are left alone. */
  update: (patch: Partial<BoardViewState>) => void;
  /**
   * Schedules a frame without changing anything. Coalesces to one animation
   * frame no matter how many times it is called, so a burst of commands costs
   * a single render.
   */
  requestRender: () => void;
  resize: () => void;
  destroy: () => void;
}

/** Longest interval a single frame may advance the animation clock by. */
/**
 * How long a port dot takes to come forward, in milliseconds.
 *
 * Short enough to feel like the dot answering the pointer rather than a
 * transition being played at you — past about 150ms a hover response starts
 * reading as lag on the way in and as a smear on the way out. `easeOutBack`
 * spends most of it in the first third, so it lands sooner than the number
 * looks.
 */
const PORT_FOCUS_MS = 90;

/**
 * How long a card's dots take to arrive, in milliseconds.
 *
 * It started slower than `PORT_FOCUS_MS`, on the reading that a card saying what
 * it offers is a calmer event than a dot answering a pointer already on it. It
 * is not — at 140ms the dots trail the card they belong to, and a card whose
 * furniture arrives after it reads as the board thinking about it.
 *
 * Its own constant even though it now agrees with the focus ease, because they
 * are answers to different questions and the next nudge to one should not have
 * to be argued about for the other.
 */
const PORT_APPEAR_MS = 90;

/** No card but the hovered one has any dot focused, and they all share this. */
const EMPTY_PORT_FOCUS: ReadonlyMap<EdgeSide, number> = new Map();

/**
 * How much of the grown dot the plus fills.
 *
 * Against the dot rather than a fixed size, so the two cannot drift apart. Below
 * about a half the glyph reads as a speck in a disc; at 1 it touches the edge
 * and the disc stops reading as a surface the plus is on.
 */
const GROW_GLYPH_FILL = 0.75;

/** The four sides a dot can sit on, so the ease can step every one each frame. */
const PORT_SIDES: readonly EdgeSide[] = ["top", "right", "bottom", "left"];

const MAX_FRAME_MS = 100;

/**
 * How faint a carried component is.
 *
 * Enough that the grid and anything under it still read through — the point of
 * positioning by hand is to see what you are about to cover — and not so faint
 * that its own figures stop being legible.
 */
const GHOST_ALPHA = 0.5;

/**
 * The id a carried component draws under.
 *
 * Reserved rather than generated: nothing in a `Design` can collide with it,
 * every id there is a uuid, and a stable id is what lets the stage pool keep one
 * container across the whole gesture instead of building a new one per frame.
 */
const GHOST_ID = "__placing";

/** A carried component as one more thing to draw, or nothing to draw. */
const toGhost = (
  placing: { component: string; at: Point } | undefined,
  components: ReadonlyMap<string, ComponentDefinition>,
  projector: Projector,
): RenderableNode | undefined => {
  if (!placing) return undefined;

  const component = components.get(placing.component);
  if (!component) return undefined;

  const depth = projector.depthAt(placing.at);
  // Behind the camera, the same filter `renderableNodes` applies to a real one.
  if (depth <= 0) return undefined;

  return {
    id: GHOST_ID,
    position: placing.at,
    label: undefined,
    component,
    replicas: 1,
    autoscales: false,
    depth,
    state: undefined,
  };
};

/** The renderable state, plus the bookkeeping only the frame loop touches. */
interface LoopState extends BoardViewState {
  /** Handle of the frame already scheduled; `0` when none is. */
  frame: number;
  destroyed: boolean;
  /** Animation time in seconds — scaled, so it is not wall-clock elapsed. */
  elapsed: number;
  /**
   * How addressed each port dot is, 0 to 1, eased toward the one under the
   * pointer — see `PORT_FOCUS_MS`.
   *
   * Keyed by SIDE alone rather than by node and side. Only one card shows its
   * dots at a time, so the map describes that card, and moving between two
   * cards' same-side dots carries the focus across rather than dipping. Keying
   * by node would grow a map entry per card ever hovered, to express a
   * transition nobody is looking at.
   */
  portFocus: Map<EdgeSide, number>;
  /**
   * How far each card's dots have faded IN, keyed by node id.
   *
   * Its own value per card rather than one global, because two cards can be
   * showing dots at once — a selected one and a hovered one — and they arrive at
   * different times. Entries are dropped once they reach zero, so the map holds
   * the cards that are showing dots plus however many are still fading out.
   */
  dotFade: Map<string, number>;
  /**
   * Which card `portFocus` describes, kept until its dots have settled back.
   *
   * Dropping it with the hover would leave the fade-out with no card to draw on
   * — a dot that had grown would blink away at full size instead of receding.
   */
  focusedNode: string | undefined;
  /**
   * Wall clock of the previous frame of ANY kind, which is what the hover ease
   * advances on.
   *
   * Deliberately not `lastFrameAt`, which only ticks while the flow is running
   * — the dots have to ease on a board that is paused, which is most of the
   * time somebody is arranging one.
   */
  hoverFrameAt: number | undefined;
  /** Timestamp of the previous animated frame, absent while paused. */
  lastFrameAt: number | undefined;
}

export const createBoardView = async (host: HTMLElement): Promise<BoardView> => {
  await waitForTheme();

  const app = new Application();
  await app.init({
    resizeTo: host,
    antialias: true,
    background: themeColour("canvas-field"),
    resolution: Math.min(window.devicePixelRatio, 2),
    autoDensity: true,
    preference: "webgl",
  });

  // Pixi's event tree is off by design: picking happens by unprojecting the
  // pointer into world space, and frames are scheduled here, not by its ticker.
  app.stage.eventMode = "none";
  app.ticker.stop();

  host.appendChild(app.canvas);

  // The world container is held at identity forever. Under a pitched camera
  // there is no single transform that expresses the projection, so every view
  // derives its own screen-space geometry from the projector instead.
  const world = new Container();
  const board = new Graphics();
  const groups = new Graphics();
  /*
   * The replica stacks, on their own layer BEHIND the edges.
   *
   * A node is drawn in two pieces at two depths: the ghost cards that say "there
   * are four of these" sit under the wiring, and the card that is actually the
   * node sits over it. Drawn together, the stack swallowed every line reaching a
   * replicated node — it extends 12 world units past the card's own right and
   * bottom edges, which is where anchors sit.
   */
  const stacks = new Graphics();
  const edges = new Graphics();
  /**
   * One child per node, each holding that node's card and every glyph on it.
   *
   * There used to be a `nodes` Graphics, an `icons` container and a `labels`
   * container in a row — every card, then every icon, then every word. Two
   * overlapping nodes drew the back one's text over the front one's card, which
   * is what a shared layer per KIND of mark buys you. `NodeStage` has the rest.
   */
  const nodes = new Container();
  /**
   * The names authored on EDGES. Over the lines so a name is never struck
   * through by its own edge, under the discs so a mark is never covered by one,
   * and under the cards because a node overlapping a label wins.
   */
  const edgeLabels = new Container();
  /**
   * The badges on EDGES, which are not a node's and so cannot live on a node's
   * stage. Under `nodes` rather than over it, beside the discs `renderEdges`
   * drew for them — a glyph floating over a card whose disc is hidden behind it
   * is the same bug one layer down.
   */
  const edgeIcons = new Container();

  const overlay = new Graphics();
  const nodeStages = new Map<string, NodeStage>();
  const labelPool = new Map<string, NodeLabels>();
  const edgeLabelPool = new Map<string, EdgeLabel>();
  const iconPool = new Map<string, PooledIcon>();
  // Its own pool: a node draws two badges, and this one changes with state.
  const badgePool = new Map<string, PooledIcon>();
  const rowIconPool = new Map<string, PooledIcon>();
  /**
   * The flag knocked out of an edge's finding disc.
   *
   * Its own pool, keyed by EDGE id — the three above are keyed by node id, and a
   * shared pool would have an edge and a node with the same id evicting each
   * other. Ids are UUIDs so that cannot happen today, which is exactly the kind
   * of thing that stops being true quietly.
   */
  const edgeBadgePool = new Map<string, PooledIcon>();
  /**
   * The plus inside a hovered port dot, in its own layer ABOVE the cards.
   *
   * At most one is ever drawn. Its own layer rather than the node's stage
   * because a dot sits ON the card boundary, so a neighbour painted later would
   * cover it — which is exactly where a dot most often is.
   */
  /**
   * The port dots, ABOVE the cards.
   *
   * They were drawn by each card into its own `Graphics`, and a node's figures
   * are pooled `Text` objects added to that same stage afterwards — so a dot on
   * the bottom edge came out from under the card's own "2.0k / 30k rps" looking
   * half transparent, which is exactly what it was.
   */
  const ports = new Graphics();
  const growIcons = new Container();
  const growPool = new Map<string, PooledIcon>();
  world.addChild(
    board,
    groups,
    stacks,
    edges,
    edgeLabels,
    edgeIcons,
    nodes,
    ports,
    growIcons,
    overlay,
  );
  app.stage.addChild(world);

  /**
   * Where a node's icons and labels are drawn — its own stage, so a mark on one
   * card can never land on the card in front of it.
   *
   * Undefined only for a node with no stage yet, which `renderNodes` running
   * first rules out; the pools guard on it rather than assume it.
   */
  const nodeStage = (nodeId: string): Container | undefined => nodeStages.get(nodeId)?.container;

  const loop: LoopState = {
    frame: 0,
    destroyed: false,
    camera: DEFAULT_CAMERA,
    design: undefined,
    solution: undefined,
    components: new Map(),
    pending: undefined,
    aimed: undefined,
    isAiming: false,
    reconnecting: undefined,
    mode: "layout",
    placing: undefined,
    selection: new Set(),
    selectedEdges: new Set(),
    selectedGroups: new Set(),
    edgeFindings: new Map(),
    edgeMarks: new Map(),
    nodeFindings: new Map(),
    criticalEdges: new Set(),
    writeSegmentIds: new Set(),
    hovered: undefined,
    marquee: undefined,
    isAnimating: () => false,
    elapsed: 0,
    portFocus: new Map(),
    dotFade: new Map(),
    focusedNode: undefined,
    hoverFrameAt: undefined,
    lastFrameAt: undefined,
  };

  const renderFrame = (timestamp: number): void => {
    loop.frame = 0;
    // A frame can still be in flight when the host unmounts — React's strict
    // double-mount makes this reliable rather than rare.
    if (loop.destroyed) return;

    // The clock advances only while animating, and only from the previous
    // *animated* frame. Measuring from the last frame of any kind would bank
    // the whole paused interval — and every pan and every parameter edit draws
    // a frame — so resuming would jump the flow forward by however long you
    // spent stopped, which reads as a glitch rather than as time passing.
    const isAnimating = loop.isAnimating();
    if (isAnimating && loop.lastFrameAt !== undefined) {
      // Clamped, because a backgrounded tab suspends rAF entirely and the first
      // frame back would otherwise carry the whole hidden interval. The dash
      // pattern is periodic, so today that jump is invisible — this is here so
      // the next thing driven off `elapsed` does not have to discover it.
      const delta = Math.min(timestamp - loop.lastFrameAt, MAX_FRAME_MS);
      loop.elapsed += delta / 1000;
    }
    loop.lastFrameAt = isAnimating ? timestamp : undefined;

    /*
     * The port dots ease on their OWN clock, which runs whether or not the
     * simulation does.
     *
     * `elapsed` above is the flow clock and stops when the flow stops — a
     * deliberate thing, and the wrong thing here: arranging a board is exactly
     * when the ticker is off and exactly when these dots are being pointed at.
     * So this measures wall time between frames of any kind, clamped for the
     * same backgrounded-tab reason.
     */
    const hoverDelta =
      loop.hoverFrameAt === undefined ? 0 : Math.min(timestamp - loop.hoverFrameAt, MAX_FRAME_MS);
    loop.hoverFrameAt = timestamp;

    // Only at rest and only in Layout: mid-connect every card offers ports, and
    // picking one of them out would be answering a question nobody asked.
    const isFocusable = loop.hovered?.kind === "port" && loop.mode === "layout" && !loop.isAiming;
    const focusedSide =
      isFocusable && loop.hovered?.kind === "port" ? loop.hovered.side : undefined;
    /*
     * The card the eased values belong to, which OUTLIVES the hover.
     *
     * Held until every dot has settled back to zero rather than dropped the
     * moment the pointer leaves — otherwise the fade out has nowhere to be
     * drawn, and a dot that grew would vanish at full size instead of receding.
     */
    const isStillEasing = [...loop.portFocus.values()].some((focus) => focus > 0);
    if (focusedSide !== undefined && loop.hovered?.kind === "port")
      loop.focusedNode = loop.hovered.id;
    else if (!isStillEasing) loop.focusedNode = undefined;
    const focusedNode = loop.focusedNode;

    const step = hoverDelta / PORT_FOCUS_MS;
    const isSettling = PORT_SIDES.map((side) => {
      const target = side === focusedSide ? 1 : 0;
      const current = loop.portFocus.get(side) ?? 0;
      if (current === target) return false;

      const next =
        current < target ? Math.min(target, current + step) : Math.max(target, current - step);
      loop.portFocus.set(side, next);
      return next !== target;
    }).some(Boolean);

    // `app.screen` is the view rectangle in stage coordinates, which is what
    // Graphics draws in. `renderer.width` is device pixels and would put the
    // projection centre in the wrong place under autoDensity.
    const screen = { width: app.screen.width, height: app.screen.height };
    const projector = createProjector(loop.camera, screen);
    /*
     * How much this frame is allowed to say. Derived here rather than pushed in
     * with the rest of the state: it is a pure function of the camera, which is
     * already on `BoardViewState`, and pushing it would make a second field that
     * can disagree with the first.
     */
    const tier = toDetailTier(loop.camera.zoom);
    renderBoard(board, projector, loop.camera, screen);

    if (loop.design) renderGroups(groups, projector, loop.design, loop.selectedGroups);
    else groups.clear();

    // Which sides each node offers a drag from. Lazy per node: only an
    // addressed card draws them, and on a board of twenty nodes that is one.
    const toCandidates = (nodeId: string): { side: EdgeSide; point: Point }[] => {
      // The design the drag would leave, so the dots are the arrangement the
      // edges around them are already drawn in.
      const design = loop.aimed ?? loop.design;
      if (!design) return [];

      const lookup = (id: string): EdgeEndpoint | undefined => {
        const renderable = byId.get(id);
        return renderable
          ? { position: renderable.position, component: renderable.component }
          : undefined;
      };

      /*
       * The ports the card WOULD have while an edge is in the air — see
       * `candidateSlots`. `pickAt` reads the same condition, which is what keeps
       * the dot the eye sees and the target the pointer takes one set.
       */
      /*
       * Only the card the pointer is near. `pending.toWorld` IS the pointer —
       * snapped to an anchor while it is over one, which is on the card and so
       * near by construction.
       */
      const pointer = loop.pending?.toWorld;
      const position = byId.get(nodeId)?.position;

      return loop.isAiming && pointer && position && offersPorts(position, pointer, projector)
        ? candidateSlots(design, lookup, nodeId)
        : loop.isAiming
          ? []
          : candidateAnchors(lookup, nodeId);
    };

    const placed = loop.design
      ? renderableNodes(loop.design, loop.components, projector, loop.solution)
      : [];

    /*
     * The ghost is just another renderable, which is what makes it cost nothing:
     * the card, the type icon, the label and the replica stack all draw from
     * this list, so a carried component gets every one of them for free and
     * looks like exactly what it is about to become. It carries no `state`,
     * because nothing has been solved for a node that does not exist — so it
     * draws the way any unsolved node draws.
     */
    const ghost = toGhost(loop.placing, loop.components, projector);
    const renderables = ghost ? [...placed, ghost] : placed;
    const byId = new Map(renderables.map((renderable) => [renderable.id, renderable]));

    renderReplicaStacks(stacks, projector, renderables);

    if (loop.design) {
      renderEdges(
        edges,
        projector,
        // While an end is over an anchor, every edge is drawn from the design
        // the release would produce — see `LoopState.aimed`.
        loop.aimed ?? loop.design,
        byId,
        loop.selectedEdges,
        loop.writeSegmentIds,
        // An empty row rather than a gated painter: `renderEdges` places the
        // discs from this map, so emptying it is how "no marks" is said without
        // the layer needing to know a tier exists.
        drawsFigures(tier) ? loop.edgeMarks : EMPTY_EDGE_MARKS,
        loop.edgeFindings,
        loop.criticalEdges,
        loop.reconnecting,
        loop.mode === "layout",
        loop.solution,
        loop.elapsed,
      );
    } else edges.clear();
    renderNodes(
      nodes,
      nodeStages,
      projector,
      renderables,
      loop.design
        ? highlightedNodeIds(loop.design, loop.selection, loop.selectedGroups)
        : loop.selection,
      hoveredNodeId(loop.hovered),
      loop.nodeFindings,
      tier,
    );

    /*
     * The dots, in their own pass and their own layer — see `ports`.
     *
     * The condition that decides which cards show them lives HERE rather than in
     * `renderNodes`, because the fade below has to step exactly the set that is
     * drawn. Two copies of "is this card offering ports" is how a dot ends up
     * fading in on a card that is not drawing one.
     */
    const highlighted = loop.design
      ? highlightedNodeIds(loop.design, loop.selection, loop.selectedGroups)
      : loop.selection;
    const hoveredCard = hoveredNodeId(loop.hovered);
    const offering = new Set(
      renderables
        .filter(({ id }) => highlighted.has(id) || hoveredCard === id || loop.isAiming)
        .map(({ id }) => id),
    );

    const appearing = hoverDelta / PORT_APPEAR_MS;
    const isArriving = renderables
      .map(({ id }) => {
        const target = offering.has(id) ? 1 : 0;
        const current = loop.dotFade.get(id) ?? 0;
        if (current === target) return false;

        const next =
          current < target
            ? Math.min(target, current + appearing)
            : Math.max(target, current - appearing);
        // Dropped at zero rather than left at it, so the map holds the cards
        // that are showing dots and not every card ever pointed at.
        if (next === 0) loop.dotFade.delete(id);
        else loop.dotFade.set(id, next);

        return next !== target;
      })
      .some(Boolean);

    renderPortDots(
      ports,
      projector,
      renderables.flatMap((renderable) => {
        const appearance = loop.dotFade.get(renderable.id) ?? 0;
        if (appearance === 0) return [];

        return [
          {
            position: renderable.position,
            candidates: toCandidates(renderable.id),
            // The card whose dots are eased, and how far each has come.
            // `focusedSide` above decides WHICH dot; this hands the whole card
            // its four values, so the three receding recede on the same frame.
            portFocus: focusedNode === renderable.id ? loop.portFocus : EMPTY_PORT_FOCUS,
            appearance,
          },
        ];
      }),
    );
    /*
     * Dimmed after the fact rather than through the render path, because every
     * one of those functions would need a "this one is a ghost" argument to say
     * the same thing. The stage is one container per node and alpha composites
     * the whole of it, card and glyphs together.
     */
    if (ghost) {
      const stage = nodeStages.get(ghost.id);
      if (stage) stage.container.alpha = GHOST_ALPHA;
    }

    const typeIcon = typeIconResolver("canvas-label-dim");
    renderIcons(nodeStage, iconPool, renderables, (renderable) => {
      const icon = typeIcon(renderable);
      return icon
        ? [
            {
              slot: "type",
              icon,
              centre: projector.project(typeIconCentre(renderable.position)),
              radius: Math.max(4, TYPE_ICON_RADIUS * projector.scaleAt(renderable.position)),
            },
          ]
        : [];
    });
    /*
     * The badges, knocked out of the discs `graph-layer` drew.
     *
     * One pool for the whole row rather than one per badge, keyed by index — a node with
     * four badges and one with one share the pool and the eviction pass drops whichever
     * slots stopped being wanted. `statusBadges` is the same function the discs
     * were placed from, so an icon cannot land on the wrong disc.
     */
    renderIcons(nodeStage, badgePool, renderables, (renderable) => {
      if (!drawsFigures(tier)) return [];

      const radius = Math.max(
        2.5,
        STATUS_BADGE_RADIUS * STATUS_BADGE_GLYPH_RATIO * projector.scaleAt(renderable.position),
      );

      const groups = statusBadgeGroups(renderable.state, loop.nodeFindings.get(renderable.id));
      const sizes = groups.map((group) => group.badges.length);

      // The icon stays PER BADGE even though the colour is per group: the run
      // says how bad, and the shapes inside it say which three things.
      return groups.flatMap((group, groupIndex) =>
        group.badges.flatMap((badge, indexInGroup) => {
          const icon = statusBadgeIcon(badge);
          if (!icon) return [];

          return [
            {
              slot: `badge${groupIndex.toString()}.${indexInGroup.toString()}`,
              icon,
              centre: projector.project(
                statusBadgeCentre(renderable.position, sizes, groupIndex, indexInGroup),
              ),
              radius,
            },
          ];
        }),
      );
    });

    /*
     * The icon knocked out of each edge's finding or async disc.
     *
     * `edgeBadges` is the same function `renderEdges` placed the discs from, so an
     * icon cannot land beside a disc instead of inside it — the same guarantee
     * `statusBadges` gives the badge row above. `badge.severity ?? "info"` is a
     * defensive fallback, not a real case: `edgeBadges` only ever sets it
     * alongside `kind === "finding"`, and this branch never runs otherwise.
     *
     * The slot IS the badge kind, which is what makes an edge carrying both keep
     * two pooled `Graphics` instead of evicting one each frame. `edgeBadges`
     * emits one entry per badge, so the same edge id appears twice and the slot is
     * the half of the key that separates them.
     */
    renderIcons(
      () => edgeIcons,
      edgeBadgePool,
      loop.design && drawsFigures(tier)
        ? edgeBadges(loop.design, byId, loop.edgeMarks, loop.edgeFindings)
        : [],
      (badge) => [
        {
          slot: badge.kind,
          icon:
            badge.kind === "finding"
              ? findingIcon(badge.severity ?? "info")
              : badge.kind === "awaited"
                ? awaitedIcon()
                : asyncIcon(),
          centre: projector.project(badge.anchor),
          radius: Math.max(2.5, EDGE_BADGE_RADIUS * 0.6 * projector.scaleAt(badge.anchor)),
        },
      ],
    );

    /*
     * The plus inside the dot under the pointer, and never more than one.
     *
     * Gated on exactly what `renderNodes` grew the dot on, because the two are
     * one mark: a plus drawn where no dot grew would sit outside it, and a dot
     * grown with no plus in it is a bigger dot that says nothing.
     */
    /*
     * The plus in the dot that is coming forward, and never more than one.
     *
     * It rides the SAME eased value the dot's radius does, so the glyph grows
     * out of the dot instead of appearing on top of an already-grown one — and
     * on the way out it shrinks back to nothing rather than blinking off. Below
     * a hair it is not drawn at all, which is what evicts the pooled `Graphics`
     * once the dot is home.
     */
    const grown = PORT_SIDES.map((side) => ({ side, focus: loop.portFocus.get(side) ?? 0 })).find(
      ({ focus }) => focus > 0.01,
    );
    const grownAt =
      grown && focusedNode !== undefined && loop.design
        ? toCandidates(focusedNode).find(({ side }) => side === grown.side)?.point
        : undefined;

    renderIcons(
      () => growIcons,
      growPool,
      grownAt && grown ? [{ id: "grow", at: grownAt, focus: grown.focus, side: grown.side }] : [],
      ({ at, focus, side }) => [
        {
          slot: "grow",
          icon: growIcon(side),
          centre: projector.project(at),
          /*
           * A fraction of the GROWN dot, on the same curve its radius takes —
           * so the glyph grows out of the dot rather than racing it, and the
           * two stay in step if either number moves.
           *
           * Lucide pads its 24-unit box, so a plus drawn at radius r spans
           * closer to 1.2r than 2r. Sizing against the dot rather than against
           * `PORT_RADIUS` is what keeps that from reading as a speck.
           */
          radius: Math.max(
            1,
            PORT_RADIUS *
              PORT_HOVER_GROWTH *
              GROW_GLYPH_FILL *
              projector.scaleAt(at) *
              easeOutBack(focus),
          ),
        },
      ],
    );

    /*
     * The icon beside each figure in a card's body.
     *
     * Its own pool, because a node draws up to five of these and the two pools above
     * draw one each — a shared pool would evict a body icon whenever the type icon for
     * the same node changed. The rows come from `bodyRows`, the same function the
     * text is placed from, so an icon cannot end up beside the wrong word.
     */
    renderIcons(nodeStage, rowIconPool, renderables, (renderable) => {
      if (!drawsFigures(tier)) return [];

      const layout = cardBodyLayout(renderable.position);
      const radius = Math.max(2.5, BODY_GLYPH_RADIUS * projector.scaleAt(renderable.position));

      return bodyRows(
        renderable.state,
        renderable.component?.archetype,
        renderable.component?.capacity.shedAbove,
      ).flatMap((row, index) => {
        const slot = layout.rows[index];
        const icon = rowIcon(row);
        if (!slot || !icon) return [];

        return [
          { slot: `row${index.toString()}`, icon, centre: projector.project(slot.glyph), radius },
        ];
      });
    });
    renderLabels(nodeStage, labelPool, projector, renderables, tier);

    if (loop.design) {
      renderEdgeLabels(edgeLabels, edgeLabelPool, projector, loop.design, byId, tier);
    }
    renderOverlay(
      overlay,
      projector,
      loop.marquee,
      loop.pending,
      // Derived here rather than pushed in, like `renderGroups`' own bounds: it is
      // a function of the design AND the selection, and pushing it would mean
      // recomputing it in both subscriptions plus on every frame of a drag.
      loop.design ? selectionBounds(loop.design, loop.selection) : null,
    );
    app.render();

    // Either clock can want the next frame. The hover ease is the one that runs
    // on a stopped board, which is what makes it visible at all.
    if (isAnimating || isSettling || isArriving) requestRender();
  };

  function requestRender(): void {
    if (loop.frame !== 0 || loop.destroyed) return;
    loop.frame = requestAnimationFrame(renderFrame);
  }

  requestRender();

  return {
    requestRender,
    update: (patch) => {
      Object.assign(loop, patch);
      requestRender();
    },
    resize: () => {
      // ResizePlugin sets its own `resize` to null when the app is destroyed, so
      // a late call throws rather than quietly doing nothing. Same two-halves
      // rule as renderFrame: guard the call here, cancel the frame in destroy.
      if (loop.destroyed) return;
      // ResizePlugin already listens on window, but it only resizes the
      // renderer — it never draws, and this app's ticker is stopped. Forcing the
      // resize synchronously rather than letting the plugin defer it to its own
      // animation frame is what guarantees the frame we then request draws at
      // the new size instead of the old one.
      app.resize();
      requestRender();
    },
    destroy: () => {
      loop.destroyed = true;
      if (loop.frame !== 0) cancelAnimationFrame(loop.frame);
      app.destroy(true, { children: true });
    },
  };
};
