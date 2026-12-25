import type { PendingConnection } from "./graph-layer";
import type { EdgeBadgeKind } from "@/board/edge-badges";
import type { BoardLight } from "@/board/light";
import type { EdgeLabelIconSpot } from "@/board/edge-label-placement";
import type { GroupKind } from "@/board/group-kinds";
import type { Hovered } from "@/board/hovered";
import type { ScreenRect } from "@/board/picking";
import type { Camera, Point } from "@/board/projection";
import type { LinkedSubject, MarkerPlacement } from "@/board/subject-links";
import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Finding, SolveResult } from "kzkt/simulation/output";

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
  /**
   * How much of the foot of the board the bottom panel covers, in screen pixels. A label drawn
   * under it is drawn and cannot be read, so the labels place themselves above it.
   */
  coveredBottomPx: number;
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
  selectedGroupIds: ReadonlySet<string>;
  /**
   * What kind of group each one is, strongest first, resolved from its tags before it crosses
   * this seam so that `render/` never reads `tags`. A group with no kind is absent.
   */
  groupKindsById: ReadonlyMap<string, readonly GroupKind[]>;
  /**
   * The worst finding naming each edge, keyed by edge id. Empty until the first
   * solve, and empty for a design nothing fired on.
   */
  edgeFindings: ReadonlyMap<string, Finding>;
  /**
   * The marks each edge draws, in row order — the same map the hit test is given.
   *
   * Resolved before it crosses this seam, like `edgeFindings`.
   * Two lists would be two packings, and slot 2 only means the third mark if the
   * painter and the pointer agree about the first two.
   */
  edgeBadges: ReadonlyMap<string, readonly EdgeBadgeKind[]>;
  /**
   * The worst finding naming each NODE, for its badge row.
   *
   */
  nodeFindings: ReadonlyMap<string, Finding>;
  /**
   * The cards whose footer is open, hold included. Decided upstream, because the pointer
   * reads the same set: bottom ports and bottom-side edge ends snap to it, and only the
   * outline eases.
   */
  openFooterNodeIds: ReadonlySet<string>;
  /**
   * The replica count each node ran, from `solution`, which decides how deep its stack is drawn
   * and so where its bottom-side edge ends look to stop. Pushed with `solution`, and handed to
   * the pointer as `BoardShowing.solvedReplicaCounts`.
   */
  solvedReplicaCounts: ReadonlyMap<string, number>;
  /** Which cards and edges are lit. Absent, everything is. */
  light?: BoardLight | undefined;
  /**
   * The chain the system's p99 waits on, as edge ids.
   *
   * Walked from the workload's sources rather than read off `setsCallerWait`
   * directly — that flag is per CALLER, so every node with a sync child carries
   * one and the raw set is a spanning forest. `simulation/critical-path.ts` says why
   * the distinction matters.
   */
  criticalEdges: ReadonlySet<string>;
  /** What the pointer is over. Brings this node's ports up to full brightness. */
  hovered: Hovered | undefined;
  /**
   * The subject whose name in the frame has the pointer or the focus. It is lit on the board.
   * It is not `hovered`: it brings up no ports or plates, and opens no panel on the board.
   */
  linked: LinkedSubject | undefined;
  /** Where the marker stands, for a linked subject that is not in view. Resolved upstream. */
  linkedMarker: MarkerPlacement | undefined;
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
  /** True while something is in the hand: an edge end, a new edge or a palette card. */
  isHoldingSomething: boolean;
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
  candidateNodeId: string | undefined;
  /** The edge whose end is being held, whose own line is not drawn. */
  heldEdgeId: string | undefined;
  /**
   * A component being held, drawn where it would land.
   */
  heldCard: { component: string; at: Point; isRefused: boolean } | undefined;
  /**
   * Cards the document already has, in hand and drawn where they would land.
   *
   * The POSITIONS arrive in `design`, not here — a move is pushed as a
   * provisional document, so edges, group panels, labels and highlights all
   * follow it for free. What is left is the pair of things a position cannot
   * say: which cards are in the air, and whether the spot under them will take
   * them.
   */
  move: { nodeIds: ReadonlySet<string>; isRefused: boolean } | undefined;
  /**
   * Governs the two render modes. While this returns false the loop runs
   * strictly on demand with the ticker stopped; while it returns true the loop
   * re-arms itself every frame. Editing is the former, a running simulation the
   * latter. A predicate rather than a flag, so the loop asks once per frame and
   * cannot fall out of step with the store the way a cached boolean could.
   */
  isAnimating: () => boolean;
}

/** What a board shows beyond the default, for a board that is watched rather than edited. */
export interface BoardViewOptions {
  /** No field and no grid: the page behind the canvas draws the ground. */
  isGroundless?: boolean;
  /** One figure per card at the tier that shows none. */
  showsHeadline?: boolean;
  /** Called once, after the first frame is drawn. */
  onFirstFrame?: () => void;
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
  /**
   * Where the last frame put the icon of each label that does not fit beside its edge, in
   * world space. The pointer is tested against these, so they are what the eye last saw.
   */
  getEdgeAnnotationIcons: () => ReadonlyMap<string, EdgeLabelIconSpot>;
  /** The graphics driver's name for the renderer, or nothing when the browser hides it. */
  rendererName: string | undefined;
  resize: () => void;
  /** Draws now rather than at the next animation frame, so a resize paints in the frame it happened. */
  renderNow: () => void;
  destroy: () => void;
}
