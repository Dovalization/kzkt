import { createStore, type StoreApi } from "zustand/vanilla";

import { GRID_STEP, type SnapStep } from "@/board/grid";
import { type Hovered } from "@/board/hovered";
import { type Camera, DEFAULT_CAMERA, type Point } from "@/board/projection";

import type { EdgeSide } from "kzkt/design/design";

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
 *
 * `panStart: Point | null` alongside `marqueeFrom: Point | null` admits states
 * that cannot happen — both set at once, one set without the other — and every
 * reader then has to check for them. This shape has exactly the states a
 * pointer can be in — the `move` arm, added in step 3b, needed no changes to
 * the existing ones.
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

/**
 * Which mode the board is in — see UI §6.
 *
 * Two, deliberately. A third was proposed (Simulation) and dissolved: its
 * controls are present in every mode, so it was not a state anybody was in or
 * out of.
 */
export type BoardMode = "layout" | "edit";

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
   *
   * **Everything here is measured from the GRAB, not from last frame**
   * _(2026-09-08)_. A per-frame delta snapped each card to its own nearest cell
   * independently, so two cards at different phases converged — half a card
   * width at the coarsest step, from a gesture that said "move these together".
   * `origins` is what makes the selection rigid, and `grabbedPoint` is what the
   * travel is measured against. `move-landing.ts` has the formula and its price.
   *
   * **Nothing is written until it lands** _(2026-09-08)_, which is the rule the
   * palette's placement and a held edge end already follow. It used to dispatch a
   * coalesced batch every frame, and a document that already holds the overlap
   * cannot refuse it: N4 asks the GESTURE, so the board draws the arrangement
   * the drop would leave and commits it once. A held card outlives its pointer-up
   * when the landing is refused — see `viewport-controls`.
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
       *
       * Without it the router would choose a side from where the target ended
       * up — and quietly overrule the one the user actually pulled from, which
       * is the only part of a drag that is a decision rather than a gesture.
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

/**
 * The move on its own.
 *
 * Named because four handlers take one — the drag, the settle, the ghost and
 * the provisional design — and each was spelling the same `Extract` by hand.
 */
export type MoveGesture = Extract<Gesture, { kind: "move" }>;

/**
 * What is selected, split by kind rather than a bare id set.
 *
 * The inspector renders different things for a node, an edge and a group, and
 * an id on its own cannot say which — edges are first-class here, so "the
 * selection" has to carry that distinction rather than have every reader
 * re-derive it.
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

export const buildGroupSelection = (id: string): Selection => ({
  nodes: new Set(),
  edges: new Set(),
  groups: new Set([id]),
});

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
   * A zoom about the middle of the board, asked for by a button or a key. A count beside the
   * factor for the reason `framingRequest` is a counter: two presses are two requests. The board
   * answers it, because the middle needs the viewport.
   */
  zoomRequest: { factor: number; count: number };
  /**
   * The snapped board point the open palette was asked for: the end of a pull, a double-click,
   * or "Add node". The chosen card lands there when there is room, and a placement starts there
   * when there is not (ADR-044). Absent when the palette opened from the keyboard or the toolbar.
   */
  palettePoint: Point | undefined;
  /** The snapped board point of the last right-click, which "Add node" asks the palette for. */
  contextMenuAt: Point | undefined;
  selection: Selection;
  /**
   * Layout or Edit — see UI §6.
   *
   * **In Edit the board is read-only as GEOMETRY and live as an instrument.**
   * Nodes do not drag, edges do not reconnect or reroute; a click picks a
   * subject to tune rather than picking a thing up. What does NOT change is the
   * board itself: it stays fully lit and fully live, because Edit is where
   * somebody changes a number and wants to see what happens, and dimming it
   * would hide the feedback that makes the edit worth making.
   *
   * Panning, zooming and the replica stepper work in both — looking is not
   * arranging, and a replica count is a value rather than a position.
   */
  mode: BoardMode;
  /**
   * What the pointer is over. Interaction state on the same reasoning as
   * `trafficFactor` — moving a pointer across a design does not change it.
   *
   * This is what lets a node face show state at rest and controls under the
   * pointer, which is how the replica steppers stopped costing a third of the
   * face permanently. It is also why picking has to consult it: the plates are
   * pickable only while they are drawn.
   */
  hovered: Hovered | undefined;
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
  gesture: Gesture;
  /**
   * How far a dragged node moves at a time.
   *
   * UI state rather than Design data — it decides how the board behaves, not
   * what a design IS, which is the same carve-out `CLAUDE.md` makes for which
   * panel is open and which theme is on. Two people editing one design may
   * choose differently and never fight, because `SNAP_STEPS` is a ladder where
   * each step divides the next.
   */
  snapStep: SnapStep;
  /**
   * Whether the component palette is open.
   *
   * Here rather than in the palette's own `useState` because nothing that opens
   * it is anywhere near it in the tree — the Cmd/Ctrl+Shift+P shortcut lives on
   * a window listener and Add node lives in the board's context menu. UI state
   * on the same carve-out `snapStep` sits in: which panel is open is not Design
   * data.
   */
  isPaletteOpen: boolean;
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
  /** Ask the board to zoom about its middle by `factor`. See `zoomRequest`. */
  requestZoom: (factor: number) => void;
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
  /** Run the sweep in flight again from its start. */
  restartSweep: () => void;
  /** Turn looping on or off, including mid-sweep. */
  setSweepLoop: (loop: boolean) => void;
  setUsdPerCostUnit: (rate: number | undefined) => void;
  setAnimating: (running: boolean) => void;
  setSelection: (selection: Selection) => void;
  setMode: (mode: BoardMode) => void;
  setHovered: (hovered: Hovered | undefined) => void;
  setGesture: (gesture: Gesture) => void;
  setSnapStep: (step: SnapStep) => void;
  /** Open or close the palette. `target` is the board point it was asked for. See `palettePoint`. */
  setPaletteOpen: (open: boolean, target?: Point) => void;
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
      zoomRequest: { factor: 1, count: 0 },
      palettePoint: undefined,
      contextMenuAt: undefined,
      selection: EMPTY_SELECTION,
      mode: "layout",
      hovered: undefined,
      trafficFactor: 1,
      sweep: undefined,
      usdPerCostUnit: undefined,
      // Starts running. A board that opens frozen looks broken rather than
      // paused, and the first thing anyone does with this tool is watch it move.
      isAnimating: true,
      gesture: { kind: "idle" },
      snapStep: GRID_STEP,
      // Closed. It is a dialog over the middle of the board, so leaving it up
      // would mean the board opens with its own canvas covered.
      isPaletteOpen: false,
      previewedComponent: undefined,

      setCamera: (next) => set({ camera: next }),
      requestFraming: () => set({ framingRequest: get().framingRequest + 1 }),
      requestZoom: (factor) => set({ zoomRequest: { factor, count: get().zoomRequest.count + 1 } }),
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

      restartSweep: () => {
        if (get().sweep === undefined) return;
        cancelSweep();
        runSweep();
      },

      setSweepLoop: (loop) => {
        const running = get().sweep;
        if (running) set({ sweep: { ...running, loop } });
      },

      setUsdPerCostUnit: (rate) =>
        set({ usdPerCostUnit: rate !== undefined && rate < 0 ? 0 : rate }),
      setAnimating: (running) => set({ isAnimating: running }),
      setSelection: (selection) => set({ selection }),
      /*
       * Changing mode ends any gesture. A half-dragged node finishing under
       * different rules is not a state anybody means to reach.
       */
      setMode: (mode) => set({ mode, gesture: IDLE }),
      setHovered: (hovered) => set({ hovered }),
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
          ...(!open && get().gesture.kind === "newEdge" ? { gesture: IDLE } : {}),
        }),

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
