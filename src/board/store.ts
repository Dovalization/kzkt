import { createStore, type StoreApi } from "zustand/vanilla";

import { GRID_STEP, type SnapStep } from "@/board/grid";
import { type Hovered, type KeptMark } from "@/board/hovered";
import { type Camera, DEFAULT_CAMERA, type Point } from "@/board/projection";
import { isSameSubject, type LinkedSubject } from "@/board/subject-links";

import type { ConnectionEnds } from "@/board/interaction/connect-edge";
import type { BoardLight } from "@/board/light";
import type { Design, EdgeSide } from "kzkt/design/design";

/**
 * Everything about how you are looking at the document, and nothing that is the
 * document.
 *
 * Camera and selection never go through `Command` and never reach the design.
 * Panning is not an edit — undo has no business walking the viewport backwards
 * — and it is also what keeps a design's canonical form meaning what it says:
 * two people looking at one design from different angles see one design.
 */

/**
 * A drag in progress, as a union rather than a bag of nullable fields.
 */
/**
 * The port a held component was chosen FOR.
 *
 * `side` rides along because it is the only part of a port drag that is a
 * DECISION rather than a gesture — without it the router would pick a side from
 * where the node ended up and quietly overrule the one that was pulled from.
 */
export interface PlacementSource {
  nodeId: string;
  /**
   * The port the edge leaves by, when the end that stayed put names one.
   *
   * Optional for two reasons, and the first stopped being "always present" on 2026-09-09.
   * A fresh pull starts AT a port and the component may still declare none — the four
   * datastores do. And a repointed end's anchor is an ordinary edge endpoint, where
   * `Edge.from`'s own `port` is optional and a design that never named one is not obliged
   * to now.
   */
  port?: string;
  side: EdgeSide;
  /**
   * The end of an EXISTING edge this placement is answering for, when it is.
   *
   * A fresh pull mints an edge; a picked-up end already has one, and the
   * question the palette answers is the same either way — what should this
   * reach? Carrying the edge's id here is what lets one arming path serve both,
   * and `node`/`port`/`side` then describe the end that STAYED put.
   */
  repoints?: { edgeId: string; end: "from" | "to" };
}

/** Nothing in progress, and the only gesture that is a constant. */
const IDLE = { kind: "idle" } as const;

export type Gesture =
  | { kind: "idle" }
  | { kind: "pan"; lastScreenPoint: Point }
  /**
   * Moving one or more cards. World rather than screen, because the whole
   * point is that the cards follow the ground under the cursor — the same
   * reason `panCamera` is written as a world constraint.
   *
   * `nodeIds`, not a single id: grabbing a card already part of a
   * multi-selection moves the whole selection rather than the one under the
   * pointer.
   */
  | {
      kind: "move";
      nodeIds: readonly string[];
      /** Where each moved card was at the grab. Rigid needs the start, not the last step. */
      origins: ReadonlyMap<string, Point>;
      /** The card under the pointer at the grab; its travel is the one the rest follow. */
      grabbed: string;
      /** The ground under the cursor at the grab, which every frame measures from. */
      grabbedPoint: Point;
      /**
       * How far the ground under the cursor has travelled since the grab.
       *
       * The whole of what a frame changes, and what makes the landing a pure
       * function of where the pointer is now — which the ghost, the clearance
       * test and the refusal all have to ask before anything is dispatched.
       */
      travel: Point;
    }
  /**
   * A new edge in hand, pulled out of an output port. Held until release, which
   * is what decides whether it becomes a connection or an insertion.
   */
  | {
      kind: "newEdge";
      fromNodeId: string;
      /**
       * The component's own name for the port the edge leaves by, where it declares one.
       *
       * Absent for the four datastores, which declare no `out` at all. An edge out of one
       * is change-data-capture or replication and has to be drawable — `ports` ranks the
       * insertion menu, it does not gate the geometry, which is invariant 7's rule for
       * `accepts` and holds here for the same reason. `Edge.from.port` is optional, so the
       * edge such a drag makes simply names none.
       */
      fromPortName: string | undefined;
      /**
       * The side the drag started on, which the finished edge fixes.
       */
      fromSide: EdgeSide;
      /**
       * Where the drag began, which is what tells a drag from a CLICK.
       *
       * A dot does both — drag to aim an edge at something, click to grow a node
       * off that side — and the two are one gesture until the pointer either
       * moves or does not. `grow-node.ts` has what the click does.
       */
      startScreenPoint: Point;
      currentScreenPoint: Point;
      /**
       * The one node offering its ports while this line is in the air.
       *
       * Part of the gesture, so it ends with the gesture whichever way that ends. It HOLDS:
       * which node answered last decides whether it goes on answering, and
       * `findCandidateNodeAt` has the two thresholds and why there are two.
       */
      candidateNodeId: string | undefined;
      /**
       * Where the new node goes, when the gesture already knows.
       *
       * A DRAG does not: the answer is wherever the pointer is let go, and the
       * palette then arms a placement so the node follows the pointer until a click
       * commits it. A CLICK on a port dot does — the side it was on is the
       * direction — so the palette places straight into this instead of arming,
       * and the dot plus a component is the whole interaction. `grow-node.ts`.
       */
      landsAt?: Point;
    }
  /**
   * A node in hand, which the document does not have yet.
   *
   * **The one gesture here that outlives the pointer.** Every other kind is held
   * between a down and an up; this one is armed by choosing a row in the palette
   * and lives until a click commits it or Escape abandons it. Nothing is written
   * to the document until then, which is the rule the board did not have — a
   * port drag creates its node the instant you let go, wherever you let go.
   *
   * `at` is a WORLD point of its own rather than a function of the cursor, and
   * that is what makes the arrows work: the pointer writes it on move, an arrow
   * key offsets it, and both are writing the same field. It also means panning
   * slides the board under a stationary ghost — aim, bring the target into view,
   * commit — where a screen-anchored ghost would drag along with the camera and
   * have nowhere to put a nudge.
   */
  | {
      kind: "placement";
      component: string;
      at: Point;
      /**
       * The port this was chosen FOR, when it was.
       *
       * An edge pulled into empty space asks what it should reach; choosing an
       * answer carries the edge along, so positioning the node drags the
       * connection with it. Absent when the palette was opened on its own,
       * which is a node with nothing attached.
       */
      from: PlacementSource | undefined;
    }
  /**
   * One end of an existing edge in hand, lifted off and following the pointer.
   *
   * **Nothing is written until it lands**, which is the rule node placement
   * already follows and the reason a dismissal can put the edge back: the
   * document still says what it always said, so reverting is doing nothing.
   * The board hides the edge's own line while its end is held, or the old
   * connection would be drawn alongside the one being aimed.
   *
   * Held between a pointer down and an up like `connect`, unless it is let go
   * over empty board — then the palette answers what it should reach, and the
   * gesture outlives the pointer the way `placing` does.
   */
  | {
      kind: "edgeEnd";
      edgeId: string;
      /** The end being moved. The other stays where it is. */
      end: "from" | "to";
      /** The node the line stays anchored to, and the side it leaves by. */
      pinnedEndNodeId: string;
      pinnedEndSide: EdgeSide;
      currentScreenPoint: Point;
      /** The one node offering its ports, as on a new edge. */
      candidateNodeId: string | undefined;
    }
  /**
   * A straight segment of an edge, being slid sideways.
   *
   * **Writes on every frame, unlike `reconnect` beside it**, and the difference
   * is which one has a preview. A held END draws a pending line the board owns,
   * so the document can wait until it lands; a segment has no such stand-in — the
   * route IS the drawn shape, so the only way to show where it is going is to
   * put it there. That is the shape `move` already has, coalesce key and all,
   * and it costs the same thing: dismissal is Cmd+Z rather than doing nothing.
   *
   * `ends` is absent until the first frame writes, and holds the two entries of
   * `waypoints` the segment's corners landed in from then on. It has to be latched: the
   * first frame may INSERT them, which renumbers everything after — and asking
   * the handles again on the next frame would find a route that has already
   * moved and insert a third and a fourth.
   */
  | {
      kind: "edgeSegment";
      edgeId: string;
      /** Which of the segments the edge offered, as `getSegmentHandles` ordered them. */
      segmentIndex: number;
      waypointIndices: [number, number] | undefined;
      isHorizontal: boolean;
      coalesceKey: string;
    }
  | {
      kind: "marquee";
      startScreenPoint: Point;
      currentScreenPoint: Point;
      /**
       * The selection when the drag began. Held so shift-drag adds instead of
       * replacing, and so nothing is committed until the pointer comes up — a
       * marquee you drag and then abandon leaves the selection alone.
       */
      base: Selection;
    };

export type MoveGesture = Extract<Gesture, { kind: "move" }>;

export type DeletionKind = "deleted" | "ungrouped";

/**
 * What is selected, split by kind rather than a bare id set.
 */
export interface Selection {
  nodes: ReadonlySet<string>;
  edges: ReadonlySet<string>;
  groups: ReadonlySet<string>;
}

export const EMPTY_SELECTION: Selection = { nodes: new Set(), edges: new Set(), groups: new Set() };

export const buildNodeSelection = (ids: Iterable<string>): Selection => ({
  nodes: new Set(ids),
  edges: new Set(),
  groups: new Set(),
});

export const buildEdgeSelection = (id: string): Selection => ({
  nodes: new Set(),
  edges: new Set([id]),
  groups: new Set(),
});

const isOnlyEdge = (selection: Selection, edgeId: string): boolean =>
  selection.nodes.size === 0 &&
  selection.groups.size === 0 &&
  selection.edges.size === 1 &&
  selection.edges.has(edgeId);

export const buildGroupSelection = (id: string): Selection => ({
  nodes: new Set(),
  edges: new Set(),
  groups: new Set([id]),
});

/**
 * The selection without the ids the document no longer holds, or the same object when it holds
 * them all. An undo can take away what is selected, and a dead id keeps the inspector open on
 * nothing.
 */
export const keepSelectionInDesign = (selection: Selection, design: Design): Selection => {
  const nodeIds = new Set(design.nodes.map((node) => node.id));
  const edgeIds = new Set(design.edges.map((edge) => edge.id));
  const groupIds = new Set((design.groups ?? []).map((group) => group.id));

  const nodes = [...selection.nodes].filter((id) => nodeIds.has(id));
  const edges = [...selection.edges].filter((id) => edgeIds.has(id));
  const groups = [...selection.groups].filter((id) => groupIds.has(id));

  const isUnchanged =
    nodes.length === selection.nodes.size &&
    edges.length === selection.edges.size &&
    groups.length === selection.groups.size;
  if (isUnchanged) return selection;

  return { nodes: new Set(nodes), edges: new Set(edges), groups: new Set(groups) };
};

/** Every number a traffic sweep needs, so the store decides none of them. */
export interface TrafficSweepOptions {
  fromTrafficFactor: number;
  toTrafficFactor: number;
  durationMs: number;
  /** The slider's own granularity, so a sweep asks for values a drag would. */
  trafficFactorStep: number;
  /** How long to sit at the top before returning. */
  holdMs: number;
  /** Start again at the bottom instead of restoring, until stopped. */
  loop: boolean;
}

export interface InteractionState {
  camera: Camera;
  /**
   * Bumped when something replaces the document with one the user has not
   * seen, so the board can frame it.
   *
   * A counter rather than a flag, for the same reason `refusal.occurrence`
   * is one: two resets in a row are two requests, and a boolean would collapse
   * them into a state nothing fires on twice. Zero means nothing has asked.
   *
   * It lives here rather than in the design store because framing needs the
   * VIEWPORT, which only the board knows — this is the request, and
   * `board.tsx` is what can answer it.
   */
  framingRequest: number;
  /**
   * The last deletion, for the word that a screen reader says. The count makes two in a row two.
   * `ungrouped` is one of groups alone, whose nodes stay.
   */
  deletion: { kind: DeletionKind; count: number } | undefined;
  /**
   * The node whose name field takes focus when the inspector shows it. A placement sets it. The
   * field clears it when it mounts, and a selection without that node clears it, so a later
   * selection of the same node does not steal focus.
   */
  nameFocusNodeId: string | undefined;
  /** The rule whose list of places the Issues panel was asked to open, until it has. */
  placeListRuleId: string | undefined;
  /**
   * A zoom about the middle of the board, asked for by a button or a key. A count beside the
   * factor for the reason `framingRequest` is a counter: two presses are two requests. The board
   * answers it, because the middle needs the viewport.
   */
  zoomRequest: { factor: number; count: number };
  /**
   * The node or edge that a name in the frame is under the pointer or the keyboard focus of. It is
   * not `hovered`: that is what the pointer is over ON the board, and it brings up a card's ports
   * and replica plates and the board's own edge panel. A link is not a pointer on the board and
   * must not do any of that. `viewport-controls` clears it when a gesture starts.
   */
  linked: LinkedSubject | undefined;
  /**
   * A pull that ended on a node that its node already calls, in that direction. The board selected
   * the edge that does, rather than draw a second one, and the edge panel offers to draw it. Gone
   * once the selection is anything other than that edge.
   */
  secondEdgeOffer: { edgeId: string; ends: ConnectionEnds } | undefined;
  /**
   * A subject that a click asked to bring into view. A count beside the subject for the reason
   * `zoomRequest` has one: two clicks on one name are two requests. The board answers it, because
   * the camera needs the viewport. The subject is `undefined` until the first request.
   */
  revealRequest: { subject: LinkedSubject | undefined; count: number };
  /**
   * The snapped board point the open palette was asked for: the end of a pull, a double-click,
   * or "Add a component". The chosen card lands there when there is room, and a placement starts there
   * when there is not (ADR-044). Absent when the palette opened from the keyboard or the toolbar.
   */
  palettePoint: Point | undefined;
  /** The snapped board point of the last right-click, which "Add node" asks the palette for. */
  contextMenuAt: Point | undefined;
  selection: Selection;
  /**
   * What the pointer is over. Interaction state on the same reasoning as
   * `trafficFactor` — moving a pointer across a design does not change it.
   */
  hovered: Hovered | undefined;
  /** The mark whose panel is kept open. See `KeptMark`. */
  kept: KeptMark | undefined;
  /**
   * The traffic slider. Interaction state, not document state: turning the
   * traffic up asks a question about a design, it does not change one — which
   * is why `canonicalDesignForm` excludes it and `solveKey` includes it.
   */
  trafficFactor: number;
  /**
   * The sweep in flight, or nothing.
   *
   * The whole options object rather than a boolean, because the transport that
   * appears while this runs has to draw WHERE the sweep is — which needs its
   * bounds, not just the fact that it is going. The slider is disabled
   * meanwhile: two things driving one value is a fight the user loses.
   */
  sweep: TrafficSweepOptions | undefined;
  /**
   * Usd per cost unit-month, the one assumption `costMonthly` grading needs.
   * `undefined` until set — an SLO reads that as `not-modelled`, the same
   * honest default every other unreachable metric gets, rather than a
   * currency the tool invented on a team's behalf.
   *
   * Interaction state on the same reasoning as `trafficFactor`: two people
   * costing one design at different blended rates are looking at one design,
   * so this must not enter `canonicalDesignForm` and must not survive into a
   * saved document. `solveKey` has no reason to include it either — it prices
   * a solve's output, and never reaches `solve()` itself.
   */
  usdPerCostUnit: number | undefined;
  /**
   * Whether traffic is animating along the edges.
   *
   * Worth being exact about, because the button invites a wrong reading: the
   * solver is steady-state and has no clock, so this does not start or stop a
   * simulation. The numbers are the same either way — what changes is whether
   * the board draws the flow moving. Stopping is a way to read a busy graph, not
   * a way to turn the traffic off; that is what the multiplier at 0 is for.
   */
  isAnimating: boolean;
  /** The browser draws the board on the CPU, which makes every step of saving wait for a frame. */
  isSoftwareRenderer: boolean;
  /** Which cards and edges are lit, set by a page that starts the board node by node. */
  light: BoardLight | undefined;
  gesture: Gesture;
  /**
   * How far a dragged node moves at a time.
   */
  snapStep: SnapStep;
  /**
   * Whether the component palette is open.
   *
   * Here rather than in the palette's own `useState` because nothing that opens
   * it is anywhere near it in the tree — the Cmd/Ctrl+Shift+P shortcut lives on
   * a window listener and "Add a component" lives in the board's context menu. UI state
   * on the same carve-out `snapStep` sits in: which panel is open is not Design
   * data.
   */
  isPaletteOpen: boolean;
  /**
   * The node the open palette changes the component of, rather than placing a new one. Absent
   * when the palette places. "Change component…" opens it, and closing the palette clears it.
   */
  paletteChangeNodeId: string | undefined;
  /**
   * Whether the traffic strip is open over the top of the board.
   *
   * Here rather than in the chip's own `useState` because the chip is in the bar and the strip is
   * in the board's cell, and neither is inside the other. UI state on the same carve-out as
   * `isPaletteOpen`: which panel is open is not Design data.
   */
  isTrafficStripOpen: boolean;
  /**
   * The component the palette is pointing at, which the inspector describes.
   *
   * A component rather than a node, and that is the whole of what makes it a
   * separate field: nothing has been placed, so there is no selection to hang
   * it on and no `NodeState` to report. The palette says which catalogue entry
   * is highlighted; the inspector already knows how to state what one IS.
   */
  previewedComponent: string | undefined;
  setCamera: (camera: Camera) => void;
  /** Ask the board to frame the whole design. See `framingRequest`. */
  requestFraming: () => void;
  recordDeletion: (kind: DeletionKind) => void;
  /** Ask the inspector to focus this node's name field. See `nameFocusNodeId`. */
  requestNameFocus: (nodeId: string) => void;
  clearNameFocus: () => void;
  requestPlaceList: (ruleId: string) => void;
  clearPlaceList: () => void;
  /** Ask the board to zoom about its middle by `factor`. See `zoomRequest`. */
  requestZoom: (factor: number) => void;
  setLinked: (subject: LinkedSubject) => void;
  /**
   * Clear the link, but only if it is still `subject`'s. A blur or an unmount that arrives after
   * another name took over must not clear that name's highlight.
   */
  clearLinked: (subject: LinkedSubject) => void;
  /** Ask the board to bring `subject` into view. See `revealRequest`. */
  requestReveal: (subject: LinkedSubject) => void;
  setContextMenuAt: (at: Point | undefined) => void;
  setTrafficFactor: (factor: number) => void;
  /**
   * Sweep the traffic up and come back, so the board can be the readout.
   *
   * Here rather than in the control that triggers it, for one concrete reason:
   * the control lives in a popover, and watching the board is the whole point —
   * so the popover is closed before the sweep starts and the component that
   * began it is already gone. A timer owned by a component that unmounts
   * mid-sweep leaves the traffic wherever the last tick put it.
   *
   * Every number is the caller's, so this holds no opinion about how fast is
   * legible or how finely the slider moves.
   */
  sweepTraffic: (options: TrafficSweepOptions) => void;
  /** Cancel a sweep and put the slider back where it was found. */
  stopSweep: () => void;
  /** Whether a run starts again at its end. It stays set between runs. */
  isSweepLooping: boolean;
  /** Turn looping on or off, including mid-sweep. */
  setSweepLoop: (loop: boolean) => void;
  setUsdPerCostUnit: (rate: number | undefined) => void;
  setAnimating: (running: boolean) => void;
  setSoftwareRenderer: (isSoftware: boolean) => void;
  setLight: (light: BoardLight | undefined) => void;
  setSelection: (selection: Selection) => void;
  /** Select the edge already there, and offer the pull's ends as a second one. */
  offerSecondEdge: (edgeId: string, ends: ConnectionEnds) => void;
  setHovered: (hovered: Hovered | undefined) => void;
  setKept: (kept: KeptMark | undefined) => void;
  setGesture: (gesture: Gesture) => void;
  setSnapStep: (step: SnapStep) => void;
  /** Open or close the palette. `target` is the board point it was asked for. See `palettePoint`. */
  setPaletteOpen: (open: boolean, target?: Point) => void;
  /** Open the palette to change the component of one node. See `paletteChangeNodeId`. */
  openPaletteToChange: (nodeId: string) => void;
  setTrafficStripOpen: (open: boolean) => void;
  setPreviewedComponent: (componentId: string | undefined) => void;
}

export type InteractionStore = StoreApi<InteractionState>;

export function createInteractionStore(camera: Camera = DEFAULT_CAMERA): InteractionStore {
  /*
   * The sweep's own bookkeeping, in the factory's closure rather than in state:
   * a frame handle and a timer are things to CANCEL, not things to render, and
   * putting them in state would invalidate every subscriber twice a frame. Per
   * store rather than per module, so two canvases cannot cancel each other.
   */
  const running: {
    frame: number | undefined;
    timer: ReturnType<typeof setTimeout> | undefined;
    resumeAt: number;
  } = { frame: undefined, timer: undefined, resumeAt: 1 };

  return createStore<InteractionState>()((set, get) => {
    const cancelSweep = () => {
      if (running.frame !== undefined) cancelAnimationFrame(running.frame);
      if (running.timer !== undefined) clearTimeout(running.timer);
      running.frame = undefined;
      running.timer = undefined;
    };

    const runSweep = () => {
      const startedAt = performance.now();

      const frame = (now: number) => {
        const inFlight = get().sweep;
        if (!inFlight) return;

        const progress = Math.min(1, (now - startedAt) / inFlight.durationMs);

        /*
         * Quantised to the slider's own step, so a sweep asks for exactly the
         * values a drag would and the solve cache sees nothing it would not
         * have seen anyway — `cache.ts` already accepts that a slider drag is
         * all misses, and this is a drag somebody else is doing.
         *
         * Linear, deliberately. Time maps to traffic here, so easing would make
         * the load appear to accelerate when it does not — a misrepresentation
         * in a tool whose whole claim is that it does not overclaim.
         */
        const raw =
          inFlight.fromTrafficFactor +
          (inFlight.toTrafficFactor - inFlight.fromTrafficFactor) * progress;
        set({
          trafficFactor: Math.round(raw / inFlight.trafficFactorStep) * inFlight.trafficFactorStep,
        });

        if (progress < 1) {
          running.frame = requestAnimationFrame(frame);
          return;
        }

        // Hold at the top before going anywhere, so the end of the sweep is
        // something you can read rather than a flicker.
        running.timer = setTimeout(() => {
          if (get().sweep?.loop === true) {
            runSweep();
            return;
          }

          set({ sweep: undefined, trafficFactor: running.resumeAt });
        }, inFlight.holdMs);
      };

      running.frame = requestAnimationFrame(frame);
    };

    return {
      camera,
      framingRequest: 0,
      deletion: undefined,
      nameFocusNodeId: undefined,
      placeListRuleId: undefined,
      zoomRequest: { factor: 1, count: 0 },
      linked: undefined,
      secondEdgeOffer: undefined,
      revealRequest: { subject: undefined, count: 0 },
      palettePoint: undefined,
      contextMenuAt: undefined,
      selection: EMPTY_SELECTION,
      hovered: undefined,
      kept: undefined,
      trafficFactor: 1,
      sweep: undefined,
      isSweepLooping: false,
      usdPerCostUnit: undefined,
      // Starts running. A board that opens frozen looks broken rather than
      // paused, and the first thing anyone does with this tool is watch it move.
      isAnimating: true,
      isSoftwareRenderer: false,
      light: undefined,
      gesture: { kind: "idle" },
      snapStep: GRID_STEP,
      // Closed. It is a dialog over the middle of the board, so leaving it up
      // would mean the board opens with its own canvas covered.
      isPaletteOpen: false,
      paletteChangeNodeId: undefined,
      isTrafficStripOpen: false,
      previewedComponent: undefined,

      // A kept panel stands at a point of the screen, so a move of the camera closes it.
      setCamera: (next) => set({ camera: next, kept: undefined }),
      requestFraming: () => set({ framingRequest: get().framingRequest + 1 }),
      recordDeletion: (kind) =>
        set({ deletion: { kind, count: (get().deletion?.count ?? 0) + 1 } }),
      requestNameFocus: (nodeId) => set({ nameFocusNodeId: nodeId }),
      clearNameFocus: () => set({ nameFocusNodeId: undefined }),
      requestPlaceList: (ruleId) => set({ placeListRuleId: ruleId }),
      clearPlaceList: () => set({ placeListRuleId: undefined }),
      requestZoom: (factor) => set({ zoomRequest: { factor, count: get().zoomRequest.count + 1 } }),
      setLinked: (subject) => set({ linked: subject }),
      clearLinked: (subject) => {
        const { linked } = get();
        if (linked && isSameSubject(linked, subject)) set({ linked: undefined });
      },
      requestReveal: (subject) =>
        set({ revealRequest: { subject, count: get().revealRequest.count + 1 } }),
      setContextMenuAt: (at) => set({ contextMenuAt: at }),
      setTrafficFactor: (factor) => set({ trafficFactor: Math.max(0, factor) }),

      sweepTraffic: (options) => {
        if (get().sweep !== undefined) return;

        // Where the user had it. A sweep is a question, not an edit, so it puts
        // the slider back where it found it — the same bargain `trafficFactor`
        // itself strikes by staying out of `canonicalDesignForm`.
        running.resumeAt = get().trafficFactor;
        set({ sweep: options });
        runSweep();
      },

      stopSweep: () => {
        cancelSweep();
        set({ sweep: undefined, trafficFactor: running.resumeAt });
      },

      setSweepLoop: (loop) => {
        const running = get().sweep;
        set({ isSweepLooping: loop, ...(running && { sweep: { ...running, loop } }) });
      },

      setUsdPerCostUnit: (rate) =>
        set({ usdPerCostUnit: rate !== undefined && rate < 0 ? 0 : rate }),
      setAnimating: (running) => set({ isAnimating: running }),
      setSoftwareRenderer: (isSoftware) => set({ isSoftwareRenderer: isSoftware }),
      setLight: (light) => set({ light }),
      setSelection: (selection) =>
        set(({ nameFocusNodeId, secondEdgeOffer }) => ({
          selection,
          nameFocusNodeId:
            nameFocusNodeId !== undefined && selection.nodes.has(nameFocusNodeId)
              ? nameFocusNodeId
              : undefined,
          secondEdgeOffer:
            secondEdgeOffer !== undefined && isOnlyEdge(selection, secondEdgeOffer.edgeId)
              ? secondEdgeOffer
              : undefined,
        })),
      offerSecondEdge: (edgeId, ends) =>
        set({ selection: buildEdgeSelection(edgeId), secondEdgeOffer: { edgeId, ends } }),
      setHovered: (hovered) => set({ hovered }),
      setKept: (kept) => set({ kept }),
      setGesture: (next) => set({ gesture: next }),
      setSnapStep: (step) => set({ snapStep: step }),

      /*
       * Closing the palette abandons the edge that opened it.
       *
       * The rule lives HERE rather than in the dialog's `onOpenChange`, because
       * the palette closes three ways — Escape, a click outside, and the
       * ⌘⇧P toggle — and only the first two go through that callback. A store
       * setter is the one place all three pass.
       *
       * `placing` is untouched on purpose: choosing a row sets that gesture and
       * THEN closes the palette, which is the one dismissal that is not an
       * abandonment. Only a `connect` still standing is a question nobody
       * answered.
       */
      setPaletteOpen: (open, target) =>
        set({
          isPaletteOpen: open,
          palettePoint: open ? target : undefined,
          paletteChangeNodeId: undefined,
          ...(!open && get().gesture.kind === "newEdge" ? { gesture: IDLE } : {}),
        }),

      openPaletteToChange: (nodeId) =>
        set({ isPaletteOpen: true, palettePoint: undefined, paletteChangeNodeId: nodeId }),

      // The strip holds the only control that stops a run, so a run stops with it.
      setTrafficStripOpen: (open) => {
        if (!open && get().sweep !== undefined) get().stopSweep();
        set({ isTrafficStripOpen: open });
      },

      setPreviewedComponent: (componentId) => set({ previewedComponent: componentId }),
    };
  });
}

/** The node offering its ports, which only a line in the air has. */
export const getCandidateNode = (gesture: Gesture): string | undefined =>
  gesture.kind === "newEdge" || gesture.kind === "edgeEnd" ? gesture.candidateNodeId : undefined;

/** Shift-click semantics, kept here so the controls do not reimplement it. */
export const withToggledNode = (selection: Selection, id: string): Selection => {
  const nodes = new Set(selection.nodes);
  if (!nodes.delete(id)) nodes.add(id);
  return { nodes, edges: selection.edges, groups: selection.groups };
};

export const withToggledEdge = (selection: Selection, id: string): Selection => {
  const edges = new Set(selection.edges);
  if (!edges.delete(id)) edges.add(id);
  return { nodes: selection.nodes, edges, groups: selection.groups };
};

export const withToggledGroup = (selection: Selection, id: string): Selection => {
  const groups = new Set(selection.groups);
  if (!groups.delete(id)) groups.add(id);
  return { nodes: selection.nodes, edges: selection.edges, groups };
};
