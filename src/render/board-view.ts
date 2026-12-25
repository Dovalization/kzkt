import { Application, Container, Graphics, type Text } from "pixi.js";

import { showsFigures, toDetailTier } from "@/board/detail-tier";
import { EDGE_BADGE_RADIUS } from "@/board/edge-geometry";
import { PENDING_TARGET } from "@/board/edge-preview";
import { getHoveredNodeId } from "@/board/hovered";
import { collectHighlightedNodeIds, getSelectionBounds } from "@/board/layout";
import { getLightLevel, toCardTint, toEdgeOpacityShare, toWordsLevel } from "@/board/light";
import { getOpenFooterDrop, toDrawnPort } from "@/board/node-frame";
import { DOT_RADIUS } from "@/board/port-geometry";
import { buildProjector, DEFAULT_CAMERA } from "@/board/projection";
import { collectWaitedOnEdgeIds } from "@/board/waited-on-edges";

import { createDotFocus } from "./animation/dot-focus";
import { easeOutBack } from "./animation/easing";
import { createFooterEase } from "./animation/footer-ease";
import { renderBoard } from "./board-layer";
import { renderCardIcons } from "./card-icons";
import { createEdgeAttachmentCache } from "./edge-attachment-cache";
import { type EdgeAnnotationView, renderEdgeAnnotations } from "./edge-labels";
import { buildEdgeBadges, renderEdges } from "./edge-layer";
import { createFlowPhases } from "./flow-dashes";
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
import { renderLinkedMarker } from "./linked-marker";
import { type NodeLabels, renderLabels } from "./node-labels";
import { buildPortCandidates } from "./port-candidates";
import { readRendererName } from "./software-renderer";
import { getThemeColour, waitForTheme } from "./theme";
import {
  BADGE_ICON_SHARE,
  buildAsyncIcon,
  buildAwaitedIcon,
  buildGrowIcon,
  buildLabelIcon,
  getFindingIcon,
  type PooledIcon,
  renderIcons,
} from "./type-icons";

import type { BoardView, BoardViewOptions, BoardViewState } from "./board-view-state";
import type { EdgeBadgeKind } from "@/board/edge-badges";
import type { EdgeLabelIconSpot } from "@/board/edge-label-placement";

/**
 * The canvas lifecycle and the frame loop.
 */

/** Shared, because a fresh `Map` per frame would evict every pooled disc. */
const EMPTY_EDGE_BADGES: ReadonlyMap<string, readonly EdgeBadgeKind[]> = new Map();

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

export const createBoardView = async (
  host: HTMLElement,
  options: BoardViewOptions = {},
): Promise<BoardView> => {
  await waitForTheme();

  const app = new Application();
  await app.init({
    resizeTo: host,
    antialias: true,
    // Black at no alpha: the buffer is premultiplied, so a colour at alpha zero would ADD itself.
    background: options.isGroundless === true ? 0x000000 : getThemeColour("canvas-field"),
    backgroundAlpha: options.isGroundless === true ? 0 : 1,
    resolution: Math.min(window.devicePixelRatio, 2),
    autoDensity: true,
    preference: "webgl",
  });

  // Pixi's event tree is off by design: picking happens by unprojecting the
  // pointer into world space, and frames are scheduled here, not by its ticker.
  app.stage.eventMode = "none";
  app.ticker.stop();

  host.appendChild(app.canvas);

  // The world container is held at identity forever: every view derives its own
  // screen-space geometry from the projector instead.
  const world = new Container();
  const board = new Graphics();
  const groups = new Graphics();
  const groupLabels = new Container();
  const groupLabelPool = new Map<string, Text>();
  const groupGlyphPool = new Map<string, PooledIcon>();
  /*
   * The replica stacks, on their own layer BEHIND the edges.
   */
  const stacks = new Graphics();
  const edges = new Graphics();
  /**
   * One child per node, each holding that node's card and every glyph on it.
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
  const linkedMarker = new Graphics();
  const nodeStages = new Map<string, NodeStage>();
  const labelPool = new Map<string, NodeLabels>();
  const attachmentCache = createEdgeAttachmentCache();
  const annotationPool = new Map<string, EdgeAnnotationView>();
  const iconPool = new Map<string, PooledIcon>();
  // Its own pool: a node draws two badges, and this one changes with state.
  const badgePool = new Map<string, PooledIcon>();
  const rowIconPool = new Map<string, PooledIcon>();
  /**
   * The flag knocked out of an edge's finding disc.
   */
  const edgeBadgePool = new Map<string, PooledIcon>();
  const labelIconPool = new Map<string, PooledIcon>();
  /**
   * The chevron inside a hovered port dot, in its own layer ABOVE the cards.
   *
   * At most one is ever drawn. Its own layer rather than the node's stage
   * because a dot sits ON the card boundary, so a neighbour painted later would
   * cover it — which is exactly where a dot most often is.
   */
  /**
   * The port dots, ABOVE the cards.
   */
  const ports = new Graphics();
  /*
   * The only state in this loop that is INTEGRATED rather than pushed.
   *
   * Everything else drawn here is handed over by `board.tsx`; these two ease per
   * frame off a wall clock and the dashes keep their phases, so they are held beside the loop.
   */
  const dotFocusEase = createDotFocus();
  const footerEase = createFooterEase();
  const flowPhases = createFlowPhases();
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
  app.stage.addChild(world, linkedMarker);

  /**
   * Where a node's icons and labels are drawn — its own stage, so a mark on one
   * card can never land on the card in front of it.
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
    heldCard: undefined,
    move: undefined,
    selectedNodeIds: new Set(),
    selectedEdgeIds: new Set(),
    selectedGroupIds: new Set(),
    groupKindsById: new Map(),
    edgeFindings: new Map(),
    edgeBadges: new Map(),
    coveredBottomPx: 0,
    nodeFindings: new Map(),
    openFooterNodeIds: new Set(),
    solvedReplicaCounts: new Map(),
    criticalEdges: new Set(),
    hovered: undefined,
    linked: undefined,
    linkedMarker: undefined,
    marquee: undefined,
    isAnimating: () => false,
    elapsedSeconds: 0,
    hoverFrameAt: undefined,
    lastFrameAt: undefined,
  };

  const firstFrame = { isDrawn: false };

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
    if (options.isGroundless === true) board.clear();
    else renderBoard(board, projector, loop.camera, screen);

    if (loop.design) {
      renderGroups(
        groups,
        projector,
        loop.design,
        loop.selectedGroupIds,
        loop.groupKindsById,
        loop.linked?.kind === "group" ? loop.linked.groupId : undefined,
      );
      renderGroupLabels(
        groupLabels,
        groupLabelPool,
        groupGlyphPool,
        projector,
        loop.design,
        loop.groupKindsById,
      );
    } else {
      groups.clear();
      renderGroupLabels(
        groupLabels,
        groupLabelPool,
        groupGlyphPool,
        projector,
        { nodes: [], groups: [] },
        new Map(),
      );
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
      !loop.isHoldingSomething && loop.hovered?.kind === "port"
        ? { nodeId: loop.hovered.nodeId, side: loop.hovered.side }
        : undefined;

    const placed = loop.design
      ? buildRenderableNodes(loop.design, loop.components, loop.solution)
      : [];

    const renderableHeldCard = toHeldCard(loop.heldCard, loop.components);
    const renderables = renderableHeldCard ? [...placed, renderableHeldCard] : placed;

    const byId = new Map(renderables.map((renderable) => [renderable.id, renderable]));
    const attachmentsFor = attachmentCache(byId);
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

    const easedFooter = footerEase.step({
      deltaMs: hoverDeltaMs,
      open: loop.openFooterNodeIds,
      present: renderables.map(({ id }) => id),
    });
    // A dim card's badges wait for its light, as its figure does.
    const footer = {
      ...easedFooter,
      getOpening: (nodeId: string) =>
        easedFooter.getOpening(nodeId) * getLightLevel(loop.light, "nodes", nodeId),
    };
    const getPortDrop = (nodeId: string) => getOpenFooterDrop(loop.openFooterNodeIds, nodeId);

    const toCandidates = (nodeId: string) =>
      buildPortCandidates(loop, byId, nodeId).map((candidate) =>
        toDrawnPort(candidate, getPortDrop(nodeId)),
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
    const offering = new Set(
      renderables
        .filter(({ id }) => highlighted.has(id) || hoveredNodeId === id || loop.isHoldingSomething)
        .map(({ id }) => id),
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
        // An empty row rather than a gated painter: `renderEdges` places the
        // discs from this map, so emptying it is how "no marks" is said without
        // the layer needing to know a tier exists.
        showsFigures(tier) ? loop.edgeBadges : EMPTY_EDGE_BADGES,
        loop.edgeFindings,
        loop.criticalEdges,
        waitedOnEdgeIds,
        loop.linked?.kind === "edge" ? loop.linked.edgeId : undefined,
        loop.heldEdgeId,
        getPortDrop,
        loop.solvedReplicaCounts,
        loop.solution,
        (edgeId, periodPx) => flowPhases.advance(edgeId, loop.elapsedSeconds, periodPx),
        (edgeId) => getLightLevel(loop.light, "edges", edgeId),
        attachmentsFor,
        screen,
      );
    } else edges.clear();
    renderNodes(
      nodes,
      nodeStages,
      projector,
      renderables,
      highlighted,
      hoveredNodeId,
      loop.linked?.kind === "node" ? loop.linked.nodeId : undefined,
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
            dotFocus: eased.buildDotFocus(renderable.id),
            appearanceShare,
          },
        ];
      }),
    );
    /** What this frame holds: the palette's held card, or a selection off the board. */
    const getHeldState = (nodeId: string): Held | undefined => {
      if (nodeId === HELD_CARD_ID) return { isRefused: loop.heldCard?.isRefused === true };
      return loop.move?.nodeIds.has(nodeId) ? { isRefused: loop.move.isRefused } : undefined;
    };

    nodeStages.forEach((stage, nodeId) => {
      const held = getHeldState(nodeId);
      markHeld(stage.container, held);
      if (!held) stage.container.tint = toCardTint(getLightLevel(loop.light, "nodes", nodeId));
      stage.container.y = -(loop.light?.lift.get(nodeId) ?? 0);
    });

    renderCardIcons(
      getStage,
      { type: iconPool, statusBadge: badgePool, bodyRow: rowIconPool },
      projector,
      renderables,
      loop.nodeFindings,
      tier,
      footer.getOpening,
      (nodeId) => toWordsLevel(getLightLevel(loop.light, "nodes", nodeId)),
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
          getFooterDrop: getPortDrop,
          solvedReplicaCounts: loop.solvedReplicaCounts,
          getEdgeLight: (edgeId) => getLightLevel(loop.light, "edges", edgeId),
          attachmentsFor,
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
          opacityShare: toEdgeOpacityShare(getLightLevel(loop.light, "edges", spot.id)),
          centre: projector.project(spot.centre),
          radiusPx: Math.max(
            2.5,
            spot.radius * BADGE_ICON_SHARE * projector.getScaleAt(spot.centre),
          ),
        },
      ],
    );

    /*
     * The icon knocked out of each edge's finding or async disc.
     *
     * `badge.severity ?? "info"` is a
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
        ? buildEdgeBadges(
            loop.design,
            byId,
            loop.edgeBadges,
            loop.edgeFindings,
            getPortDrop,
            loop.solvedReplicaCounts,
            attachmentsFor,
          )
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
          opacityShare: toEdgeOpacityShare(getLightLevel(loop.light, "edges", badge.id)),
          radiusPx: Math.max(
            2.5,
            EDGE_BADGE_RADIUS * BADGE_ICON_SHARE * projector.getScaleAt(badge.centre),
          ),
        },
      ],
    );

    // The glyph offers a click, so none is drawn while an end is held — not even on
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

    renderLabels(
      getStage,
      labelPool,
      projector,
      renderables,
      tier,
      options.showsHeadline === true,
      (nodeId) => toWordsLevel(getLightLevel(loop.light, "nodes", nodeId)),
    );

    renderOverlay(
      overlay,
      projector,
      loop.marquee,
      loop.pending,
      loop.design ? getSelectionBounds(loop.design, loop.selectedNodeIds) : null,
    );
    renderLinkedMarker(linkedMarker, loop.linkedMarker);
    app.render();
    if (!firstFrame.isDrawn) {
      firstFrame.isDrawn = true;
      options.onFirstFrame?.();
    }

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
    rendererName: "gl" in app.renderer ? readRendererName(app.renderer.gl) : undefined,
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
    renderNow: () => {
      if (loop.destroyed) return;
      if (loop.frame !== 0) cancelAnimationFrame(loop.frame);
      loop.frame = 0;
      renderFrame(performance.now());
    },
    destroy: () => {
      loop.destroyed = true;
      if (loop.frame !== 0) cancelAnimationFrame(loop.frame);
      app.destroy(true, { children: true });
    },
  };
};
