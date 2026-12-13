import { Application, Container, Graphics, type Text } from "pixi.js";

import { showsFigures, toDetailTier } from "@/board/detail-tier";
import { EDGE_BADGE_RADIUS } from "@/board/edge-geometry";
import { PENDING_TARGET } from "@/board/edge-preview";
import { getHoveredNodeId } from "@/board/hovered";
import { collectHighlightedNodeIds, getSelectionBounds } from "@/board/layout";
import { buildStatusBadgeGroups } from "@/board/node-badges";
import { toDrawnPort } from "@/board/node-frame";
import { DOT_RADIUS } from "@/board/port-geometry";
import { buildProjector, DEFAULT_CAMERA } from "@/board/projection";
import { collectWaitedOnEdgeIds } from "@/board/waited-on-edges";

import { createDotFocus } from "./animation/dot-focus";
import { easeOutBack } from "./animation/easing";
import { createFooterEase } from "./animation/footer-ease";
import { renderBoard } from "./board-layer";
import { renderCardIcons } from "./card-icons";
import { type EdgeAnnotationView, renderEdgeAnnotations } from "./edge-labels";
import { buildEdgeBadges, renderEdges } from "./edge-layer";
import {
  buildRenderableNodes,
  DOT_HOVER_GROWTH,
  type HoveredPort,
  type NodeStage,
  renderNodes,
  renderOverlay,
  renderPortDots,
  renderReplicaStacks,
} from "./graph-layer";
import { renderGroupLabels, renderGroups } from "./group-layer";
import { type Held, HELD_CARD_ID, markHeld, toHeldCard } from "./held-card";
import { type NodeLabels, renderLabels } from "./node-labels";
import { buildPortCandidates } from "./port-candidates";
import { getThemeColour, waitForTheme } from "./theme";
import {
  buildAsyncIcon,
  buildAwaitedIcon,
  buildGrowIcon,
  buildLabelIcon,
  getFindingIcon,
  type PooledIcon,
  renderIcons,
} from "./type-icons";

import type { BoardView, BoardViewState } from "./board-view-state";
import type { EdgeBadgeKind } from "@/board/edge-badges";
import type { EdgeLabelIconSpot } from "@/board/edge-label-placement";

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

/** Shared, because a fresh `Map` per frame would evict every pooled disc. */
const EMPTY_EDGE_BADGES: ReadonlyMap<string, readonly EdgeBadgeKind[]> = new Map();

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
  const groupLabels = new Container();
  const groupLabelPool = new Map<string, Text>();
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
   * The names authored on EDGES, each beside its line where nothing is under it. ABOVE the
   * cards, because a plate may run a small margin onto the frame of one and has to be legible
   * there. It never reaches a card's title or figures, so no text is covered.
   */
  const edgeAnnotations = new Container();
  /**
   * The discs of the names that became icons, beside the discs of the other marks on edges
   * and under the cards for the same reason theirs are.
   */
  const edgeAnnotationDiscs = new Graphics();
  /**
   * A name that no clear spot holds, shown while its edge is hovered or selected. ABOVE the
   * cards, because it is drawn over what it was kept off and the cards would clip it.
   */
  const revealedAnnotations = new Container();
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
  const annotationPool = new Map<string, EdgeAnnotationView>();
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
  const labelIconPool = new Map<string, PooledIcon>();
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
  const dotFocusEase = createDotFocus();
  const footerEase = createFooterEase();
  const focusedIcons = new Container();
  const focusedPool = new Map<string, PooledIcon>();
  const labelIcons: { spots: ReadonlyMap<string, EdgeLabelIconSpot> } = { spots: new Map() };
  world.addChild(
    board,
    groups,
    groupLabels,
    stacks,
    edges,
    edgeAnnotationDiscs,
    edgeIcons,
    nodes,
    edgeAnnotations,
    ports,
    focusedIcons,
    revealedAnnotations,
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
    isHoldingSomething: false,
    phantom: undefined,
    candidateNodeId: undefined,
    heldEdgeId: undefined,
    mode: "layout",
    heldCard: undefined,
    move: undefined,
    selectedNodeIds: new Set(),
    selectedEdgeIds: new Set(),
    selectedGroupIds: new Set(),
    edgeFindings: new Map(),
    edgeBadges: new Map(),
    coveredBottomPx: 0,
    nodeFindings: new Map(),
    criticalEdges: new Set(),
    writeRequestClassIds: new Set(),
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

    // `app.screen` is the view rectangle in stage coordinates, which is what
    // Graphics draws in. `renderer.width` is device pixels and would put the
    // projection centre in the wrong place under autoDensity.
    const screen = { width: app.screen.width, height: app.screen.height };
    const projector = buildProjector(loop.camera, screen);
    /*
     * How much this frame is allowed to say. Derived here rather than pushed in
     * with the rest of the state: it is a pure function of the camera, which is
     * already on `BoardViewState`, and pushing it would make a second field that
     * can disagree with the first.
     */
    const tier = toDetailTier(loop.camera.zoom);
    renderBoard(board, projector, loop.camera, screen);

    if (loop.design) {
      renderGroups(groups, projector, loop.design, loop.selectedGroupIds);
      renderGroupLabels(groupLabels, groupLabelPool, projector, loop.design);
    } else {
      groups.clear();
      renderGroupLabels(groupLabels, groupLabelPool, projector, { nodes: [], groups: [] });
    }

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
    const hoveredPort: HoveredPort | undefined =
      !loop.isHoldingSomething && loop.hovered?.kind === "port" && loop.mode === "layout"
        ? { nodeId: loop.hovered.nodeId, side: loop.hovered.side }
        : undefined;
    /*
     * The card the eased values belong to, which OUTLIVES the hover.
     *
     * Held until every dot has settled back to zero rather than dropped the
     * moment the pointer leaves — otherwise the fade out has nowhere to be
     * drawn, and a dot that grew would vanish at full size instead of receding.
     */

    const placed = loop.design
      ? buildRenderableNodes(loop.design, loop.components, loop.solution)
      : [];

    /*
     * The held card is just another renderable, which is what makes it cost nothing:
     * the card, the type icon, the label and the replica stack all draw from
     * this list, so a carried component gets every one of them for free and
     * looks like exactly what it is about to become. It carries no `state`,
     * because nothing has been solved for a node that does not exist — so it
     * draws the way any unsolved node draws.
     */
    const renderableHeldCard = toHeldCard(loop.heldCard, loop.components);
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
      });

    const footer = footerEase.step({
      deltaMs: hoverDeltaMs,
      withBadges: new Set(
        renderables
          .filter(
            ({ id, state }) => buildStatusBadgeGroups(state, loop.nodeFindings.get(id)).length > 0,
          )
          .map(({ id }) => id),
      ),
      present: renderables.map(({ id }) => id),
    });

    const toCandidates = (nodeId: string) =>
      buildPortCandidates(loop, byId, nodeId).map((candidate) =>
        toDrawnPort(candidate, footer.getDrop(nodeId)),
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
      ? collectHighlightedNodeIds(loop.design, loop.selectedNodeIds, loop.selectedGroupIds)
      : loop.selectedNodeIds;
    const hoveredNodeId = getHoveredNodeId(loop.hovered);
    const addressedNodeIds =
      hoveredNodeId === undefined
        ? loop.selectedNodeIds
        : new Set([...loop.selectedNodeIds, hoveredNodeId]);
    const waitedOnEdgeIds = collectWaitedOnEdgeIds(addressedNodeIds, loop.solution?.nodes ?? {});
    /*
     * Layout only. A dot in Edit is a control that does nothing — the board is
     * read-only as geometry there, so it cannot be dragged and cannot be
     * clicked, and drawing it anyway is the board offering something it will
     * refuse. `showing()` blanks the hit test on the same reading.
     */
    const offering = new Set(
      loop.mode === "layout"
        ? renderables
            .filter(
              ({ id }) => highlighted.has(id) || hoveredNodeId === id || loop.isHoldingSomething,
            )
            .map(({ id }) => id)
        : [],
    );

    const eased = dotFocusEase.step({
      deltaMs: hoverDeltaMs,
      hoveredPort,
      toCandidates: toCandidates,
      offering,
      present: renderables.map(({ id }) => id),
    });
    const focusedNodeId = eased.focusedNodeId;

    renderReplicaStacks(stacks, projector, renderables, footer.getDrop);

    if (loop.design) {
      renderEdges(
        edges,
        projector,
        // While an end is over an anchor, every edge is drawn from the design
        // the release would produce — see `LoopState.provisional`.
        loop.provisional ?? loop.design,
        byId,
        loop.selectedEdgeIds,
        loop.writeRequestClassIds,
        // An empty row rather than a gated painter: `renderEdges` places the
        // discs from this map, so emptying it is how "no marks" is said without
        // the layer needing to know a tier exists.
        showsFigures(tier) ? loop.edgeBadges : EMPTY_EDGE_BADGES,
        loop.edgeFindings,
        loop.criticalEdges,
        waitedOnEdgeIds,
        loop.heldEdgeId,
        loop.mode === "layout",
        footer.getDrop,
        loop.solution,
        loop.elapsedSeconds,
      );
    } else edges.clear();
    renderNodes(
      nodes,
      nodeStages,
      projector,
      renderables,
      highlighted,
      hoveredNodeId,
      loop.nodeFindings,
      tier,
      footer,
    );

    renderPortDots(
      ports,
      projector,
      renderables.flatMap((renderable) => {
        const appearanceShare = eased.getAppearanceShare(renderable.id);
        if (appearanceShare === 0) return [];

        return [
          {
            position: renderable.position,
            candidates: toCandidates(renderable.id),
            // The card whose dots are eased, and how far each has come.
            // `focusedSide` above decides WHICH dot; this hands the whole card
            // its four values, so the three receding recede on the same frame.
            dotFocus: eased.buildDotFocus(renderable.id),
            appearanceShare,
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
      return loop.move?.nodeIds.has(nodeId) ? { isRefused: loop.move.isRefused } : undefined;
    };

    for (const [nodeId, stage] of nodeStages) markHeld(stage.container, getHeldState(nodeId));

    renderCardIcons(
      getStage,
      { type: iconPool, statusBadge: badgePool, bodyRow: rowIconPool },
      projector,
      renderables,
      loop.nodeFindings,
      tier,
      footer.getOpening,
    );

    /*
     * Before the glyphs, because a label that does not fit becomes a disc on its line and the
     * glyph goes in the disc. The answer is kept for the pointer, which has to hit the disc the
     * eye last saw.
     */
    const hoveredEdgeId =
      loop.hovered?.kind === "edge" || loop.hovered?.kind === "edgeBadge"
        ? loop.hovered.edgeId
        : undefined;
    labelIcons.spots = loop.design
      ? renderEdgeAnnotations({
          container: edgeAnnotations,
          revealedContainer: revealedAnnotations,
          discs: edgeAnnotationDiscs,
          pool: annotationPool,
          projector,
          design: loop.design,
          byId,
          tier,
          selectedEdgeIds: loop.selectedEdgeIds,
          hoveredEdgeId,
          edgeBadges: loop.edgeBadges,
          screen,
          coveredBottomPx: loop.coveredBottomPx,
        })
      : new Map();

    renderIcons(
      () => edgeIcons,
      labelIconPool,
      [...labelIcons.spots].map(([id, spot]) => ({ id, ...spot })),
      (spot) => [
        {
          slot: "label",
          icon: buildLabelIcon(),
          centre: projector.project(spot.centre),
          radiusPx: Math.max(2.5, spot.radius * 0.6 * projector.getScaleAt(spot.centre)),
        },
      ],
    );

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
      loop.design && showsFigures(tier)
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
          centre: projector.project(badge.centre),
          radiusPx: Math.max(2.5, EDGE_BADGE_RADIUS * 0.6 * projector.getScaleAt(badge.centre)),
        },
      ],
    );

    /*
     * The plus in the dot that is coming forward, and never more than one.
     *
     * It rides the SAME eased value the dot's radius does, so the glyph grows
     * out of the dot instead of appearing on top of an already-grown one — and
     * on the way out it shrinks back to nothing rather than blinking off. Below
     * a hair it is not drawn at all, which is what evicts the pooled `Graphics`
     * once the dot is home.
     */
    // The plus offers a click, so no plus is drawn while an end is held — not even on
    // a dot that is still fading back from an earlier hover.
    const focusedSlot = loop.isHoldingSomething ? undefined : dotFocusEase.getFocusedSlot();
    const focusedDot =
      focusedSlot && focusedNodeId !== undefined && loop.design
        ? toCandidates(focusedNodeId)[focusedSlot.slot]
        : undefined;
    const focusedAt = focusedDot?.point;

    renderIcons(
      () => focusedIcons,
      focusedPool,
      focusedAt && focusedSlot && focusedDot
        ? [{ id: "focused", at: focusedAt, focus: focusedSlot.focus, side: focusedDot.side }]
        : [],
      ({ at, focus, side }) => [
        {
          slot: "focused",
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
          radiusPx: Math.max(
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

    renderLabels(getStage, labelPool, projector, renderables, tier);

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

    // Any clock can want the next frame. The hover and footer eases are the ones that
    // run on a stopped board, which is what makes them visible at all.
    const isAnyClockMoving = isAnimating || eased.isMoving || footer.isMoving;
    if (isAnyClockMoving) requestRender();
  };

  function requestRender(): void {
    if (loop.frame !== 0 || loop.destroyed) return;
    loop.frame = requestAnimationFrame(renderFrame);
  }

  requestRender();

  return {
    requestRender,
    getEdgeAnnotationIcons: () => labelIcons.spots,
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
