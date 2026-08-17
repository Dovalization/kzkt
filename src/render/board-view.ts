import { Application, Container, Graphics } from "pixi.js";

import { EDGE_BADGE_RADIUS } from "@/board/edge-geometry";
import { type Hovered, hoveredNodeId } from "@/board/hovered";
import { selectionBounds } from "@/board/layout";
import { statusBadgeGroupsFor } from "@/board/node-badges";
import { bodyRowsFor } from "@/board/node-figures";
import {
  STATUS_BADGE_GLYPH_RATIO,
  STATUS_BADGE_RADIUS,
  statusBadgeCentre,
  TYPE_ICON_RADIUS,
  typeIconCentre,
} from "@/board/node-frame";
import { BODY_GLYPH_RADIUS, cardBodyLayout } from "@/board/node-geometry";
import { type ScreenRect } from "@/board/picking";
import { type Camera, createProjector, DEFAULT_CAMERA } from "@/board/projection";
import { PALETTE } from "@/shared/lib/palette";

import { waitForBoardFont } from "./board-font";
import { renderBoard } from "./board-layer";
import { type CursorPool, type RemoteCursor, renderCursors } from "./cursor-layer";
import { edgeBadges, renderEdges } from "./edge-layer";
import {
  type HeldNode,
  type NodeStage,
  type PendingConnection,
  renderableNodes,
  renderNodes,
  renderOverlay,
} from "./graph-layer";
import { highlightedNodeIds, renderGroups } from "./group-layer";
import { type NodeLabels, renderLabels } from "./node-labels";
import {
  asyncIcon,
  findingIcon,
  type PooledIcon,
  renderIcons,
  rowIconFor,
  statusBadgeIconFor,
  typeIconFor,
} from "./type-icons";

import type { EdgeMarkKind } from "@/board/edge-marks";
import type { Design } from "@/design/design";
import type { ComponentDef } from "@/registry/component";
import type { Finding, SolveResult } from "@/simulation/output";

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

export { type RemoteCursor } from "./cursor-layer";
export { type HeldNode, type PendingConnection } from "./graph-layer";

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
  components: ReadonlyMap<string, ComponentDef>;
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
   * and its message into the hover — `statusBadgesFor` folds it into the same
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
   * what a `WorkloadSpec` is — and so the mapping from `TrafficSegment.kind` to
   * a set of ids is made once, in the layer that owns the document.
   */
  writeSegmentIds: ReadonlySet<string>;
  /**
   * Other people's pointers, in world space. Empty when nobody else is here,
   * which is every scenario, every solo design and every board with no room.
   *
   * Resolved upstream like everything else crossing this seam: redaction already
   * happened at the socket, so a `name` absent here is one this reader is not
   * entitled to rather than one the renderer chose to withhold.
   */
  cursors: readonly RemoteCursor[];
  /**
   * Nodes somebody ELSE is editing, keyed by node id. Resolved upstream, and
   * never containing this client's own holds — you are not shown to yourself.
   */
  heldNodes: ReadonlyMap<string, HeldNode>;
  /** What the pointer is over. Brings this node's ports up to full brightness. */
  hovered: Hovered | undefined;
  /** Screen-space, and absent when no marquee is being dragged. */
  marquee: ScreenRect | undefined;
  /** The rubber-band line while an edge is being pulled from a port. */
  pending: PendingConnection | undefined;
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
const MAX_FRAME_MS = 100;

/** The renderable state, plus the bookkeeping only the frame loop touches. */
interface LoopState extends BoardViewState {
  /** Handle of the frame already scheduled; `0` when none is. */
  frame: number;
  destroyed: boolean;
  /** Animation time in seconds — scaled, so it is not wall-clock elapsed. */
  elapsed: number;
  /** Timestamp of the previous animated frame, absent while paused. */
  lastFrameAt: number | undefined;
}

export const createBoardView = async (host: HTMLElement): Promise<BoardView> => {
  await waitForBoardFont();

  const app = new Application();
  await app.init({
    resizeTo: host,
    antialias: true,
    background: 0x05080f,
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
   * The badges on EDGES, which are not a node's and so cannot live on a node's
   * stage. Under `nodes` rather than over it, beside the discs `renderEdges`
   * drew for them — a glyph floating over a card whose disc is hidden behind it
   * is the same bug one layer down.
   */
  const edgeIcons = new Container();
  const overlay = new Graphics();
  /**
   * Above everything, the overlay included: a cursor is the one mark on the
   * board belonging to a person rather than to the document, and a marquee
   * drawn over somebody's pointer reads as the board having lost them.
   */
  const cursors = new Graphics();
  const cursorLabels = new Container();
  const cursorPool: CursorPool = new Map();
  const nodeStages = new Map<string, NodeStage>();
  const labelPool = new Map<string, NodeLabels>();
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
  world.addChild(board, groups, edges, edgeIcons, nodes, overlay, cursors, cursorLabels);
  app.stage.addChild(world);

  /**
   * Where a node's icons and labels are drawn — its own stage, so a mark on one
   * card can never land on the card in front of it.
   *
   * Undefined only for a node with no stage yet, which `renderNodes` running
   * first rules out; the pools guard on it rather than assume it.
   */
  const stageFor = (nodeId: string): Container | undefined => nodeStages.get(nodeId)?.container;

  const loop: LoopState = {
    frame: 0,
    destroyed: false,
    camera: DEFAULT_CAMERA,
    design: undefined,
    solution: undefined,
    components: new Map(),
    pending: undefined,
    selection: new Set(),
    selectedEdges: new Set(),
    selectedGroups: new Set(),
    edgeFindings: new Map(),
    edgeMarks: new Map(),
    nodeFindings: new Map(),
    criticalEdges: new Set(),
    writeSegmentIds: new Set(),
    hovered: undefined,
    cursors: [],
    heldNodes: new Map(),
    marquee: undefined,
    isAnimating: () => false,
    elapsed: 0,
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

    // `app.screen` is the view rectangle in stage coordinates, which is what
    // Graphics draws in. `renderer.width` is device pixels and would put the
    // projection centre in the wrong place under autoDensity.
    const screen = { width: app.screen.width, height: app.screen.height };
    const projector = createProjector(loop.camera, screen);
    renderBoard(board, projector, loop.camera, screen);

    if (loop.design) renderGroups(groups, projector, loop.design, loop.selectedGroups);
    else groups.clear();

    const renderables = loop.design
      ? renderableNodes(loop.design, loop.components, projector, loop.solution)
      : [];
    const byId = new Map(renderables.map((renderable) => [renderable.id, renderable]));

    if (loop.design) {
      renderEdges(
        edges,
        projector,
        loop.design,
        byId,
        loop.selectedEdges,
        loop.writeSegmentIds,
        loop.edgeMarks,
        loop.edgeFindings,
        loop.criticalEdges,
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
      loop.pending !== undefined,
      loop.nodeFindings,
      loop.heldNodes,
    );
    const typeIcon = typeIconFor(PALETTE.labelDim);
    renderIcons(stageFor, iconPool, renderables, (renderable) => {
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
     * slots stopped being wanted. `statusBadgesFor` is the same function the discs
     * were placed from, so an icon cannot land on the wrong disc.
     */
    renderIcons(stageFor, badgePool, renderables, (renderable) => {
      const radius = Math.max(
        2.5,
        STATUS_BADGE_RADIUS * STATUS_BADGE_GLYPH_RATIO * projector.scaleAt(renderable.position),
      );

      const groups = statusBadgeGroupsFor(renderable.state, loop.nodeFindings.get(renderable.id));
      const sizes = groups.map((group) => group.badges.length);

      // The icon stays PER BADGE even though the colour is per group: the run
      // says how bad, and the shapes inside it say which three things.
      return groups.flatMap((group, groupIndex) =>
        group.badges.flatMap((badge, indexInGroup) => {
          const icon = statusBadgeIconFor(badge);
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
     * `statusBadgesFor` gives the badge row above. `badge.severity ?? "info"` is a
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
      loop.design ? edgeBadges(loop.design, byId, loop.edgeMarks, loop.edgeFindings) : [],
      (badge) => [
        {
          slot: badge.kind,
          icon: badge.kind === "finding" ? findingIcon(badge.severity ?? "info") : asyncIcon(),
          centre: projector.project(badge.anchor),
          radius: Math.max(2.5, EDGE_BADGE_RADIUS * 0.6 * projector.scaleAt(badge.anchor)),
        },
      ],
    );

    /*
     * The icon beside each figure in a card's body.
     *
     * Its own pool, because a node draws up to five of these and the two pools above
     * draw one each — a shared pool would evict a body icon whenever the type icon for
     * the same node changed. The rows come from `bodyRowsFor`, the same function the
     * text is placed from, so an icon cannot end up beside the wrong word.
     */
    renderIcons(stageFor, rowIconPool, renderables, (renderable) => {
      const layout = cardBodyLayout(renderable.position);
      const radius = Math.max(2.5, BODY_GLYPH_RADIUS * projector.scaleAt(renderable.position));

      return bodyRowsFor(renderable.state, renderable.component?.archetype).flatMap(
        (row, index) => {
          const slot = layout.rows[index];
          const icon = rowIconFor(row);
          if (!slot || !icon) return [];

          return [
            { slot: `row${index.toString()}`, icon, centre: projector.project(slot.glyph), radius },
          ];
        },
      );
    });
    renderLabels(stageFor, labelPool, projector, renderables, loop.heldNodes);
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
    /*
     * On wall-clock `timestamp`, not `elapsed`.
     *
     * `elapsed` advances only while the simulation runs, and cursors have to
     * move while the board is idle — which is most of the time somebody is
     * watching you work. Driving the tween off the animation clock would freeze
     * every remote pointer the moment traffic stopped.
     */
    const renderedCursors = renderCursors(
      cursors,
      cursorLabels,
      cursorPool,
      projector,
      loop.cursors,
      timestamp,
    );
    app.render();

    // The flow, and now a cursor part-way to its newest position — the first
    // thing since the removed card tween that animates on a paused board, and
    // the reason `renderCursors` reports back rather than returning void.
    if (isAnimating || renderedCursors) {
      requestRender();
    }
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
