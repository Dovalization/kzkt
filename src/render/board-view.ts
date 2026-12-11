import { Application, Container, Graphics } from "pixi.js";

import { drawsFigures, toDetailTier } from "@/board/detail-tier";
import { EDGE_BADGE_RADIUS } from "@/board/edge-geometry";
import { PENDING_TARGET } from "@/board/edge-preview";
import {
  buildCandidatePortPoints,
  buildCandidatePorts,
  collectPinnedPorts,
} from "@/board/edge-slots";
import { getHoveredNodeId, type Hovered } from "@/board/hovered";
import { getSelectionBounds } from "@/board/layout";
import { buildStatusBadgeGroups } from "@/board/node-badges";
import { buildBodyRows } from "@/board/node-figures";
import {
  getStatusBadgeCentre,
  STATUS_BADGE_GLYPH_RATIO,
  STATUS_BADGE_RADIUS,
} from "@/board/node-frame";
import { CREST, getCrestCentre } from "@/board/node-geometry";
import { BODY_GLYPH_RADIUS, buildCardBodyLayout } from "@/board/node-geometry";
import { type ScreenRect } from "@/board/picking";
import { DOT_RADIUS } from "@/board/port-geometry";
import { type Camera, createProjector, DEFAULT_CAMERA } from "@/board/projection";

import { createDotFocus } from "./animation/dot-focus";
import { easeOutBack } from "./animation/easing";
import { renderBoard } from "./board-layer";
import { type EdgeLabel, renderEdgeLabels } from "./edge-labels";
import { buildEdgeBadges, renderEdges } from "./edge-layer";
import {
  type AimedPort,
  buildRenderableNodes,
  DOT_HOVER_GROWTH,
  type NodeStage,
  type PendingConnection,
  renderNodes,
  renderOverlay,
  renderPortDots,
  renderReplicaStacks,
} from "./graph-layer";
import { collectHighlightedNodeIds, renderGroups } from "./group-layer";
import { type Held, HELD_CARD_ID, markHeld, toHeldCard } from "./held-card";
import { getNodeName, type NodeLabels, renderLabels } from "./node-labels";
import { getThemeColour, waitForTheme } from "./theme";
import {
  buildAsyncIcon,
  buildAwaitedIcon,
  buildGrowIcon,
  buildTypeIconResolver,
  getFindingIcon,
  getRowIcon,
  getStatusBadgeIcon,
  type PooledIcon,
  renderIcons,
} from "./type-icons";

import type { EdgeBadgeKind } from "@/board/edge-badges";
import type { EdgeEndpoint } from "@/board/edge-geometry";
import type { Point } from "@/board/projection";
import type { BoardMode } from "@/board/store";
import type { Design, EdgeSide } from "kzkt/design/design";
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
const EMPTY_EDGE_BADGES: ReadonlyMap<string, readonly EdgeBadgeKind[]> = new Map();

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
  selectedNodeIds: ReadonlySet<string>;
  /** Kept apart from `selectedNodeIds` because the inspector treats edges differently. */
  selectedEdgeIds: ReadonlySet<string>;
  /** Kept apart from `selectedNodeIds` for the same reason `selectedEdgeIds` is. */
  selectedGroups: ReadonlySet<string>;
  /**
   * The worst finding naming each edge, keyed by edge id. Empty until the first
   * solve, and empty for a design nothing fired on.
   *
   * Already reduced to one per edge, and already ranked, because `render/` must
   * not hold a second opinion about which finding matters most — `compareByRank` is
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
  edgeBadges: ReadonlyMap<string, readonly EdgeBadgeKind[]>;
  /**
   * The worst finding naming each NODE, for its badge row.
   *
   * The finding itself rather than a flag, because the badge carries its title
   * and its message into the hover — `buildStatusBadges` folds it into the same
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
  provisional: Design | undefined;
  /**
   * Whether an END is in the air, as opposed to a node being positioned.
   *
   * Separate from `pending`, which is also set while a chosen component follows
   * the pointer — there the click PLACES the node, so offering a card's ports as
   * targets would take that click. This is the question the ports are actually
   * about: is something looking for a side to land on.
   */
  isHoldingEdgeEnd: boolean;
  /**
   * Where a loose end stands while it is over open board.
   *
   * `PENDING_TARGET` is looked up at this point, and nowhere else — it is added
   * to the anchor lookup and never to `renderables`, so no card is painted for
   * it. What it buys is the source card re-spacing from the first frame of a
   * drag. `edge-preview.ts`.
   */
  phantom: Point | undefined;
  /**
   * The one node offering its ports while a line is in the air.
   *
   * Decided in `viewport-controls` and pushed, because it HOLDS — which node
   * answered last is what decides whether it goes on answering, and that is
   * state rather than a fact about this frame. `findCandidateNodeAt`.
   */
  candidateNode: string | undefined;
  /** The edge whose end is being held, whose own line is not drawn. */
  heldEdgeId: string | undefined;
  /** Layout or Edit. In Edit the board is read-only as geometry — UI §6. */
  mode: BoardMode;
  /**
   * A component being carried, drawn where it would land.
   *
   * The REAL face at reduced alpha rather than a placeholder: the card is
   * 192×120 and carries five figures, and half the reason to position one by
   * hand is to not overlap something. A name plate would be more work to draw
   * and would say less about the footprint being committed to.
   */
  heldCard: { component: string; at: Point; isRefused: boolean } | undefined;
  /**
   * Cards the document already has, in hand and drawn where they would land.
   *
   * The POSITIONS arrive in `design`, not here — a carry is pushed as a
   * provisional document, so edges, group panels, labels and highlights all
   * follow it for free. What is left is the pair of things a position cannot
   * say: which cards are in the air, and whether the spot under them will take
   * them.
   */
  carry: { nodeIds: ReadonlySet<string>; isRefused: boolean } | undefined;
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
  applyViewPatch: (patch: Partial<BoardViewState>) => void;
  /**
   * Schedules a frame without changing anything. Coalesces to one animation
   * frame no matter how many times it is called, so a burst of commands costs
   * a single render.
   */
  requestRender: () => void;
  resize: () => void;
  destroy: () => void;
}

/**
 * How much of the grown dot the plus fills.
 *
 * Against the dot rather than a fixed size, so the two cannot drift apart. Below
 * about a half the glyph reads as a speck in a disc; at 1 it touches the edge
 * and the disc stops reading as a surface the plus is on.
 */
const GROW_GLYPH_FILL = 0.75;

const MAX_FRAME_MS = 100;

/** The renderable state, plus the bookkeeping only the frame loop touches. */
interface LoopState extends BoardViewState {
  /** Handle of the frame already scheduled; `0` when none is. */
  frame: number;
  destroyed: boolean;
  /** Animation time in seconds — scaled, so it is not wall-clock elapsed. */
  elapsedSeconds: number;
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
    background: getThemeColour("canvas-field"),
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
  /*
   * The only state in this loop that is INTEGRATED rather than pushed.
   *
   * Everything else drawn here is handed over by `board.tsx`; these two ease per
   * frame off a wall clock, so they are held beside the loop rather than in it.
   */
  const portFocus = createDotFocus();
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
  const getStage = (nodeId: string): Container | undefined => nodeStages.get(nodeId)?.container;

  const loop: LoopState = {
    frame: 0,
    destroyed: false,
    camera: DEFAULT_CAMERA,
    design: undefined,
    solution: undefined,
    components: new Map(),
    pending: undefined,
    provisional: undefined,
    isHoldingEdgeEnd: false,
    phantom: undefined,
    candidateNode: undefined,
    heldEdgeId: undefined,
    mode: "layout",
    heldCard: undefined,
    carry: undefined,
    selectedNodeIds: new Set(),
    selectedEdgeIds: new Set(),
    selectedGroups: new Set(),
    edgeFindings: new Map(),
    edgeBadges: new Map(),
    nodeFindings: new Map(),
    criticalEdges: new Set(),
    writeSegmentIds: new Set(),
    hovered: undefined,
    marquee: undefined,
    isAnimating: () => false,
    elapsedSeconds: 0,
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
      // the next thing driven off `elapsedSeconds` does not have to discover it.
      const deltaMs = Math.min(timestamp - loop.lastFrameAt, MAX_FRAME_MS);
      loop.elapsedSeconds += deltaMs / 1000;
    }
    loop.lastFrameAt = isAnimating ? timestamp : undefined;

    /*
     * The port dots ease on their OWN clock, which runs whether or not the
     * simulation does.
     *
     * `elapsedSeconds` above is the flow clock and stops when the flow stops — a
     * deliberate thing, and the wrong thing here: arranging a board is exactly
     * when the ticker is off and exactly when these dots are being pointed at.
     * So this measures wall time between frames of any kind, clamped for the
     * same backgrounded-tab reason.
     */
    const hoverDeltaMs =
      loop.hoverFrameAt === undefined ? 0 : Math.min(timestamp - loop.hoverFrameAt, MAX_FRAME_MS);
    loop.hoverFrameAt = timestamp;

    /*
     * The one dot of the four, however it came to be the one.
     *
     * Two things can name it and they never overlap. At rest in Layout it is
     * the dot under the pointer, which a click would grow a node from. With a
     * line in the air it is the dot the release would land on — every card is
     * offering ports then, and picking out the one that will actually take the
     * drop is the whole reason to draw any of it.
     *
     * One value rather than two, because the treatment is one treatment: the
     * addressed dot comes forward and the rest recede. Only the chevron differs,
     * and it belongs to the click alone — a glyph saying "add a node this way"
     * on a dot that is about to receive an edge would be answering the wrong
     * question.
     */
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
      /*
       * The design AS IT IS, never the one the drag would leave.
       *
       * `buildCandidatePortPoints` already models the arrangement after one more edge —
       * one slot per edge on the side, plus one for the edge being added — so
       * handing it `loop.provisional`, where the pending edge is already an edge,
       * counts that edge twice. On a card with one edge on its left it drew
       * three dots at −18 / 0 / +18 while the edges themselves attached at
       * −12 / +12, so the highlighted dot sat between the two the line could
       * actually land on and a third stood for an edge nobody was adding.
       *
       * The current design gives −12 / +12: the same points the provisional design's
       * edges attach at, and the same point `pickAt` resolves. All four agree
       * again — the dots, the drawn edges, the line's end, and the drop.
       */
      const design = loop.design;
      if (!design) return [];

      const getEndpoint = (id: string): EdgeEndpoint | undefined => {
        const renderable = byId.get(id);
        return renderable
          ? { position: renderable.position, component: renderable.component }
          : undefined;
      };

      /*
       * The ports the card WOULD have while an edge is in the air — see
       * `buildCandidatePortPoints`. `pickAt` reads the same condition, which is what keeps
       * the dot the eye sees and the target the pointer takes one set.
       */
      const position = byId.get(nodeId)?.position;
      /*
       * The card the drag came OUT of always offers, however far the pointer
       * has gone.
       *
       * `offersPorts` is a proximity gate and the right one for every other
       * card — it is what stopped the board painting dots on all of them at
       * once. The source is not another card: it is holding one end of the line
       * on screen, and the dot that end left from vanishing the moment you drag
       * clear of it leaves the line coming out of nothing.
       */
      const isSource = loop.pending?.fromNode === nodeId;

      /*
       * The SOURCE card draws the one port its line leaves from, and no others.
       *
       * It drew its whole row, which offered the user nineteen ports on a choice they
       * had already made — the drag started at a port, and this gesture cannot move it.
       * What the dot is for is that the line has something to come out of, which one dot
       * does.
       */
      if (loop.isHoldingEdgeEnd && position && isSource) {
        const from = loop.pending?.fixedEndPoint;
        if (!from) return [];

        // The nearest port to where the line actually leaves, rather than an exact match:
        // `fixedEndPoint` is captured at the grab and the ports are computed, and asking for
        // equality between the two would drop the dot on a rounding difference.
        const nearest = buildCandidatePortPoints(getEndpoint, nodeId).reduce<
          { side: EdgeSide; point: Point; slot: number } | undefined
        >((closest, dot) => {
          const getDistanceToPointer = (at: Point) => Math.hypot(at.x - from.x, at.y - from.y);
          return closest && getDistanceToPointer(closest.point) <= getDistanceToPointer(dot.point)
            ? closest
            : dot;
        }, undefined);

        return nearest ? [nearest] : [];
      }

      const withheld = collectPinnedPorts(design, nodeId, loop.pending?.heldEdge);
      return loop.isHoldingEdgeEnd && position && loop.candidateNode === nodeId
        ? // The pointer, so only the side being aimed at offers its ports.
          buildCandidatePortPoints(getEndpoint, nodeId, loop.phantom, withheld)
        : loop.isHoldingEdgeEnd
          ? []
          : buildCandidatePorts(getEndpoint, nodeId);
    };

    /*
     * The one dot of the four, and only ever at REST.
     *
     * It picked out the drop's target during a drag too, on the reading that a
     * hover and an aim mean the same thing to the user. They do not: at rest
     * the dot is the only thing on the card saying anything, where mid-drag it
     * lands in the middle of a line, an arrowhead and three other dots, and a
     * mark at twice the size reads as a blob rather than an answer.
     *
     * Nothing is lost by dropping it. The line already snaps to the anchor it
     * would take, which says the same thing with a mark that is already there.
     */
    const addressedPort: AimedPort | undefined =
      !loop.isHoldingEdgeEnd && loop.hovered?.kind === "port" && loop.mode === "layout"
        ? { nodeId: loop.hovered.id, side: loop.hovered.side }
        : undefined;
    /*
     * The card the eased values belong to, which OUTLIVES the hover.
     *
     * Held until every dot has settled back to zero rather than dropped the
     * moment the pointer leaves — otherwise the fade out has nowhere to be
     * drawn, and a dot that grew would vanish at full size instead of receding.
     */

    const placed = loop.design
      ? buildRenderableNodes(loop.design, loop.components, projector, loop.solution)
      : [];

    /*
     * The held card is just another renderable, which is what makes it cost nothing:
     * the card, the type icon, the label and the replica stack all draw from
     * this list, so a carried component gets every one of them for free and
     * looks like exactly what it is about to become. It carries no `state`,
     * because nothing has been solved for a node that does not exist — so it
     * draws the way any unsolved node draws.
     */
    const renderableHeldCard = toHeldCard(loop.heldCard, loop.components, projector);
    const renderables = renderableHeldCard ? [...placed, renderableHeldCard] : placed;

    const byId = new Map(renderables.map((renderable) => [renderable.id, renderable]));
    // A place, not a card — see `LoopState.phantom`. It joins the lookup the
    // anchors resolve through so the pending edge is an ordinary claim, and
    // joins nothing else.
    if (loop.phantom)
      byId.set(PENDING_TARGET, {
        id: PENDING_TARGET,
        position: loop.phantom,
        component: undefined,
        replicas: 1,
        nominalRps: 0,
        state: undefined,
        autoscales: false,
        label: "",
        depth: 0,
      });

    /*
     * The dots, in their own pass and their own layer — see `ports`.
     *
     * **After `byId`, which is not a style choice.** `toCandidates` closes over
     * it, so stepping the ease any earlier reads it inside its own temporal dead
     * zone — a `ReferenceError` thrown mid-frame, which kills the render loop
     * and freezes everything the ticker was drawing. TypeScript cannot see it
     * through the closure and no test renders a frame, so the only witness is
     * the running board.
     *
     * The condition that decides which cards show them lives HERE rather than in
     * `renderNodes`, because the fade below has to step exactly the set that is
     * drawn. Two copies of "is this card offering ports" is how a dot ends up
     * fading in on a card that is not drawing one.
     */
    const highlighted = loop.design
      ? collectHighlightedNodeIds(loop.design, loop.selectedNodeIds, loop.selectedGroups)
      : loop.selectedNodeIds;
    const hoveredCard = getHoveredNodeId(loop.hovered);
    /*
     * Layout only. A dot in Edit is a control that does nothing — the board is
     * read-only as geometry there, so it cannot be dragged and cannot be
     * clicked, and drawing it anyway is the board offering something it will
     * refuse. `showing()` blanks the hit test on the same reading.
     */
    const offering = new Set(
      loop.mode === "layout"
        ? renderables
            .filter(({ id }) => highlighted.has(id) || hoveredCard === id || loop.isHoldingEdgeEnd)
            .map(({ id }) => id)
        : [],
    );

    const eased = portFocus.step({
      deltaMs: hoverDeltaMs,
      aimedPort: addressedPort,
      toCandidates: toCandidates,
      offering,
      present: renderables.map(({ id }) => id),
    });
    const focusedNode = eased.focusedNode;

    renderReplicaStacks(stacks, projector, renderables);

    if (loop.design) {
      renderEdges(
        edges,
        projector,
        // While an end is over an anchor, every edge is drawn from the design
        // the release would produce — see `LoopState.provisional`.
        loop.provisional ?? loop.design,
        byId,
        loop.selectedEdgeIds,
        loop.writeSegmentIds,
        // An empty row rather than a gated painter: `renderEdges` places the
        // discs from this map, so emptying it is how "no marks" is said without
        // the layer needing to know a tier exists.
        drawsFigures(tier) ? loop.edgeBadges : EMPTY_EDGE_BADGES,
        loop.edgeFindings,
        loop.criticalEdges,
        loop.heldEdgeId,
        loop.mode === "layout",
        loop.solution,
        loop.elapsedSeconds,
      );
    } else edges.clear();
    renderNodes(
      nodes,
      nodeStages,
      projector,
      renderables,
      loop.design
        ? collectHighlightedNodeIds(loop.design, loop.selectedNodeIds, loop.selectedGroups)
        : loop.selectedNodeIds,
      getHoveredNodeId(loop.hovered),
      loop.nodeFindings,
      tier,
    );

    renderPortDots(
      ports,
      projector,
      renderables.flatMap((renderable) => {
        const appearance = eased.appearance(renderable.id);
        if (appearance === 0) return [];

        return [
          {
            position: renderable.position,
            candidates: toCandidates(renderable.id),
            // The card whose dots are eased, and how far each has come.
            // `focusedSide` above decides WHICH dot; this hands the whole card
            // its four values, so the three receding recede on the same frame.
            portFocus: eased.buildDotFocus(renderable.id),
            appearance,
          },
        ];
      }),
    );
    /*
     * Dimmed after the fact rather than through the render path, because every
     * one of those functions would need a "this one is a held card" argument to say
     * the same thing. The stage is one container per node and alpha composites
     * the whole of it, card and glyphs together.
     */
    /** What this frame holds: the palette's held card, or a selection off the board. */
    const getHeldState = (nodeId: string): Held | undefined => {
      if (nodeId === HELD_CARD_ID) return { isRefused: loop.heldCard?.isRefused === true };
      return loop.carry?.nodeIds.has(nodeId) ? { isRefused: loop.carry.isRefused } : undefined;
    };

    for (const [nodeId, stage] of nodeStages) markHeld(stage.container, getHeldState(nodeId));

    /*
     * The type glyph, knocked out of the crest `graph-layer` drew.
     *
     * `canvas-field` rather than a label tone: the disc is filled with the component's
     * category hue and the glyph is the hole in it, which is the same construction the
     * badge row uses one size down. Drawn at every tier, including `shape` — a crest is
     * the one mark on a card that says what the node IS, and that is worth most at the
     * distance where the figures are gone.
     */
    const typeIcon = buildTypeIconResolver("canvas-field");
    renderIcons(getStage, iconPool, renderables, (renderable) => {
      const icon = typeIcon(renderable);
      return icon
        ? [
            {
              slot: "type",
              icon,
              centre: projector.project(getCrestCentre(renderable.position)),
              radius: Math.max(
                4,
                CREST.radius * CREST.glyphRatio * projector.getScaleAt(renderable.position),
              ),
            },
          ]
        : [];
    });
    /*
     * The badges, knocked out of the discs `graph-layer` drew.
     *
     * One pool for the whole row rather than one per badge, keyed by index — a node with
     * four badges and one with one share the pool and the eviction pass drops whichever
     * slots stopped being wanted. `buildStatusBadges` is the same function the discs
     * were placed from, so an icon cannot land on the wrong disc.
     */
    renderIcons(getStage, badgePool, renderables, (renderable) => {
      if (!drawsFigures(tier)) return [];

      const radius = Math.max(
        2.5,
        STATUS_BADGE_RADIUS * STATUS_BADGE_GLYPH_RATIO * projector.getScaleAt(renderable.position),
      );

      const groups = buildStatusBadgeGroups(renderable.state, loop.nodeFindings.get(renderable.id));
      const sizes = groups.map((group) => group.badges.length);

      // The icon stays PER BADGE even though the colour is per group: the run
      // says how bad, and the shapes inside it say which three things.
      return groups.flatMap((group, groupIndex) =>
        group.badges.flatMap((badge, indexInGroup) => {
          const icon = getStatusBadgeIcon(badge);
          if (!icon) return [];

          return [
            {
              slot: `badge${groupIndex.toString()}.${indexInGroup.toString()}`,
              icon,
              centre: projector.project(
                getStatusBadgeCentre(renderable.position, sizes, groupIndex, indexInGroup),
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
     * `buildEdgeBadges` is the same function `renderEdges` placed the discs from, so an
     * icon cannot land beside a disc instead of inside it — the same guarantee
     * `buildStatusBadges` gives the badge row above. `badge.severity ?? "info"` is a
     * defensive fallback, not a real case: `buildEdgeBadges` only ever sets it
     * alongside `kind === "finding"`, and this branch never runs otherwise.
     *
     * The slot IS the badge kind, which is what makes an edge carrying both keep
     * two pooled `Graphics` instead of evicting one each frame. `buildEdgeBadges`
     * emits one entry per badge, so the same edge id appears twice and the slot is
     * the half of the key that separates them.
     */
    renderIcons(
      () => edgeIcons,
      edgeBadgePool,
      loop.design && drawsFigures(tier)
        ? buildEdgeBadges(loop.design, byId, loop.edgeBadges, loop.edgeFindings)
        : [],
      (badge) => [
        {
          slot: badge.kind,
          icon:
            badge.kind === "finding"
              ? getFindingIcon(badge.severity ?? "info")
              : badge.kind === "awaited"
                ? buildAwaitedIcon()
                : buildAsyncIcon(),
          centre: projector.project(badge.anchor),
          radius: Math.max(2.5, EDGE_BADGE_RADIUS * 0.6 * projector.getScaleAt(badge.anchor)),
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
    // The chevron is the CLICK's, so it stays out of a drag entirely — see
    // `addressedPort` for why the two share everything else.
    const grown = loop.isHoldingEdgeEnd ? undefined : portFocus.grownSlot();
    const grownDot =
      grown && focusedNode !== undefined && loop.design
        ? toCandidates(focusedNode)[grown.slot]
        : undefined;
    const grownAt = grownDot?.point;

    renderIcons(
      () => growIcons,
      growPool,
      grownAt && grown && grownDot
        ? [{ id: "grow", at: grownAt, focus: grown.focus, side: grownDot.side }]
        : [],
      ({ at, focus, side }) => [
        {
          slot: "grow",
          icon: buildGrowIcon(side),
          centre: projector.project(at),
          /*
           * A fraction of the GROWN dot, on the same curve its radius takes —
           * so the glyph grows out of the dot rather than racing it, and the
           * two stay in step if either number moves.
           *
           * Lucide pads its 24-unit box, so a plus drawn at radius r spans
           * closer to 1.2r than 2r. Sizing against the dot rather than against
           * `DOT_RADIUS` is what keeps that from reading as a speck.
           */
          radius: Math.max(
            1,
            DOT_RADIUS *
              DOT_HOVER_GROWTH *
              GROW_GLYPH_FILL *
              projector.getScaleAt(at) *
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
     * the same node changed. The rows come from `buildBodyRows`, the same function the
     * text is placed from, so an icon cannot end up beside the wrong word.
     */
    renderIcons(getStage, rowIconPool, renderables, (renderable) => {
      if (!drawsFigures(tier)) return [];

      const layout = buildCardBodyLayout(renderable.position);
      const radius = Math.max(2.5, BODY_GLYPH_RADIUS * projector.getScaleAt(renderable.position));

      return buildBodyRows(
        renderable.state,
        renderable.component?.archetype,
        renderable.component?.baseline.shedAbove,
        renderable.waitedOn && getNodeName(renderable.waitedOn),
      ).flatMap((row, index) => {
        const slot = layout.rows[index];
        const icon = getRowIcon(row);
        if (!slot || !icon) return [];

        return [
          { slot: `row${index.toString()}`, icon, centre: projector.project(slot.glyph), radius },
        ];
      });
    });
    renderLabels(getStage, labelPool, projector, renderables, tier);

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
      loop.design ? getSelectionBounds(loop.design, loop.selectedNodeIds) : null,
    );
    app.render();

    // Either clock can want the next frame. The hover ease is the one that runs
    // on a stopped board, which is what makes it visible at all.
    if (isAnimating || eased.isMoving) requestRender();
  };

  function requestRender(): void {
    if (loop.frame !== 0 || loop.destroyed) return;
    loop.frame = requestAnimationFrame(renderFrame);
  }

  requestRender();

  return {
    requestRender,
    applyViewPatch: (patch) => {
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
