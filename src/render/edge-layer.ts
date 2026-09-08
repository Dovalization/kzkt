import { type Graphics } from "pixi.js";

import { resolveEdgeAnchors } from "@/board/edge-anchors";
import { BEND_HANDLE_RADIUS, segmentHandles } from "@/board/edge-bends";
import {
  EDGE_BADGE_RADIUS,
  edgeApexPoint,
  type EdgeEndpoint,
  edgeMarkCentre,
  edgePath,
} from "@/board/edge-geometry";
import { type EdgeMarkKind, type FlowTrack, flowTracks } from "@/board/edge-marks";
import { PENDING_EDGE } from "@/board/edge-preview";
import { PORT_RADIUS } from "@/board/port-geometry";
import { type Point, type Projector } from "@/board/projection";
import { MODE_COLOUR, SEVERITY_COLOUR, TRACK_COLOUR } from "@/shared/lib/colours";

import { FLOW_SPEED, strokeFlowDashes } from "./flow-dashes";
import { IDLE_ALPHA, PALETTE, themeColour } from "./theme";

import type { RenderableNode } from "./graph-layer";
import type { EdgeAttachment } from "@/board/edge-anchors";
import type { Design } from "kzkt/design/design";
import type { Severity } from "kzkt/registry/rule";
import type { EdgeState, Finding, SolveResult } from "kzkt/simulation/output";

/**
 * Edges, their flow and their arrowheads.
 *
 * Separate from `graph-layer` along the seam that was already there: nodes are
 * quads traced on the ground plane and edges are curves bowed off it, and the
 * two share no drawing primitive — `traceRect` belongs to one and the quadratic
 * sampling to the other.
 */

/**
 * Where an edge starts looking amplified, and where it is fully so.
 *
 * `amplification` is attempted over base — `1` is a call tried once. The floor
 * is above 1 rather than at it because a settled solve carries a hair of
 * rounding, and every edge on the board tinting faintly red would say nothing.
 * The ceiling is 2: past "everything is being sent twice" the colour has made
 * its point and the inspector carries the figure.
 */
const AMPLIFICATION = { floor: 1.05, full: 2 };

/**
 * The width an edge is drawn at, from the rate it carries.
 *
 * **The first continuous quantity this channel has held**, and the argument is
 * that it was the wrong tenant before. Width used to be three steps — base,
 * critical path, selected — a boolean and a UI state in the only geometric
 * channel an edge has. Meanwhile the most basic fact about a flow, and the one
 * every other diagram encodes first, had no channel at all: how much goes down
 * here was a number on hover.
 *
 * **Why width can hold a rate when speed could not.** `flow-dashes.ts` records
 * why the dash-speed encoding died: "speed can only ever carry a bounded
 * quantity, and a request rate is unbounded", because past a fraction of a
 * period per frame the pattern aliases backwards. Width has no such cliff — a
 * log scale simply compresses, and an edge carrying ten times another is
 * visibly thicker without either leaving the range.
 *
 * The reference is the top of the band a real board sits in rather than a
 * theoretical ceiling: past it every edge is already at full width, which is a
 * true statement about a board that saturated.
 */
const EDGE_WIDTH = { min: 1.6, max: 6.5, reference: 50_000 };

/**
 * Whether anything goes down here at all.
 *
 * Exactly zero rather than a threshold. A branch nothing reaches computes to a
 * true zero — the multiplications that get there have a zero in them — so the
 * test needs no epsilon, and a trickle of 0.2 rps is traffic somebody can point
 * at rather than an absence.
 */
const isIdle = (state: EdgeState | undefined): boolean => (state?.attemptedRps ?? 0) <= 0;

/**
 * How thick an edge with NO rate is drawn, in world units.
 *
 * The same 4 as `graph-layer`'s `PENDING_EDGE_WIDTH`, for the argument written
 * there and never applied here: `EDGE_WIDTH.min` "is the bottom of a rate ramp",
 * so it answers "how much traffic" with the smallest possible amount — where the
 * true answer is that the question does not apply. A hairline among carrying
 * edges reads as a broken or disabled edge, which is a claim the model never
 * makes; at a carrying edge's own weight, greyed and still, it reads as what it
 * is.
 */
const IDLE_WIDTH = 4;

const edgeWidth = (state: EdgeState | undefined): number => {
  if (isIdle(state)) return IDLE_WIDTH;

  const rate = state?.attemptedRps ?? 0;
  const ramp = Math.log10(1 + rate) / Math.log10(1 + EDGE_WIDTH.reference);

  return EDGE_WIDTH.min + (EDGE_WIDTH.max - EDGE_WIDTH.min) * Math.min(1, Math.max(0, ramp));
};

/**
 * How far along the amplification ramp an edge sits, `0` to `1`.
 *
 * One derived number driving both the hue and the line's opacity, so the two
 * cannot disagree about how amplified an edge is.
 */
export const amplificationRamp = (state: EdgeState | undefined): number => {
  if (!state) return 0;

  const span = AMPLIFICATION.full - AMPLIFICATION.floor;
  return Math.min(1, Math.max(0, (state.amplification - AMPLIFICATION.floor) / span));
};

/**
 * What colour an edge is: the pipe, and nothing else.
 *
 * Selection wins — knowing what you are about to edit beats knowing what runs
 * through it, the same reasoning `renderNodes` uses for its outline.
 *
 * Below that it is one neutral colour, and both things it USED to carry were
 * taken away on evidence. It rode `amplification` toward red, which made health
 * the fourth channel on an edge saying health — the stroke's hue, the stroke's
 * opacity, the dash colour and the finding disc, all one subject. Health lives
 * on the FLOW now, which is the honest home: amplification is a fact about the
 * requests, not about the wire.
 *
 * Then it briefly carried the traffic's KIND, blue for reads and violet for
 * writes, and that lasted about an hour. `carries` is sparse and absent means
 * ALL, so a mixed edge is the DEFAULT — on any design nobody annotated, every
 * edge is mixed and the hue is a constant either way. It read as informative
 * only on `feed.read-path`, which annotates five of seven edges and is the
 * least representative design in the corpus. Kind stays in the panel, where
 * `carries` is stated in words.
 */
const edgeColour = (isSelected: boolean, state: EdgeState | undefined): number => {
  if (isSelected) return PALETTE.nodeSelected;

  /*
   * Grey, and specifically NOT amber or red.
   *
   * `trackColour` states the board's one rule — "warm means something is wrong,
   * and nothing else does" — and an edge carrying nothing is not a fault the
   * model has found. An orphaned branch often IS a problem, and saying so is a
   * rule's job, with the repair attached; painting it warm here would be the UI
   * making a claim the solver never made.
   */
  return isIdle(state) ? PALETTE.labelDim : PALETTE.edge;
};

/**
 * How solid the edge's own line is.
 *
 * A solved edge dims so the flow reads ON it rather than fighting it. This used
 * to ride the amplification ramp — quiet when ordinary, full strength when
 * everything was being sent twice — which was the right instinct while hue
 * carried health. Hue carries KIND now, so opacity riding a health ramp would
 * be the one channel left saying something the colour beside it does not.
 */
const edgeAlpha = (state: EdgeState | undefined): number => {
  // Under a carrying edge's own line, so a dead branch recedes behind the live
  // one it hangs off rather than competing with it at equal weight.
  if (isIdle(state)) return IDLE_ALPHA;

  return state ? 0.6 : 0.9;
};

/**
 * Where a track's colour comes off the ramp.
 *
 * Two inputs, and the worse one wins: requests being LOST outranks requests
 * being retried, because a retry that succeeds cost latency and a timeout cost
 * the request. The thresholds are deliberately coarse — this is a reasoning
 * tool, and "some of this is failing" is the claim it can support. The figures
 * are in the panel.
 */
const TRACK = { losing: 0.01, amplifying: AMPLIFICATION.floor };

/**
 * Where a track sits on the health ramp, as the key rather than the colour.
 *
 * Split from `trackColour` so the edge hover panel can say the same thing in
 * words — "retrying", "losing requests" — without re-deriving the thresholds
 * this decides against. Two readers of one number is exactly the
 * `callerWaitMs` situation; the thresholds live here once.
 */
export const trackLevel = (track: FlowTrack): keyof typeof TRACK_COLOUR => {
  if (track.losing >= TRACK.losing) return "failing";
  if (track.amplifying >= TRACK.amplifying) return "degraded";

  return "healthy";
};

/**
 * A track's colour, and healthy is NOT one.
 *
 * Green said "this is fine" on every edge of every working board, which is the
 * same failure the status badges avoid by drawing nothing at all when nothing
 * is wrong: a mark on everything marks nothing. Worse, it spent the one channel
 * that should mean "look here" on the case that never needs looking at.
 *
 * A healthy flow is near-white — `--canvas-flow` — so the board's rule is one
 * line: **warm means something is wrong, and nothing else does.** Any amber or
 * red anywhere is worth walking toward, and a working board carries none.
 */
const trackColour = (track: FlowTrack): number => {
  const level = trackLevel(track);

  return level === "healthy" ? PALETTE.flow : themeColour(TRACK_COLOUR[level]);
};

/** One dash track: what colour, how far off the curve, which weave, how fast. */
interface DrawnTrack {
  colour: number;
}

/**
 * The dash tracks to draw.
 *
 * Selection collapses to one, because picking an edge out of a graph matters
 * more than reading its traffic while you are already looking at its panel.
 *
 * `INTERLEAVED_PHASE` is gone with this. It existed to stop two same-speed
 * trains overlapping on ONE curve; separated in space, they no longer need
 * separating in time — and they could not be told apart by phase anyway now
 * that colour means health rather than segment.
 */
const drawnTracks = (isSelected: boolean, tracks: readonly FlowTrack[]): DrawnTrack[] => {
  if (isSelected) return [{ colour: PALETTE.nodeSelected }];
  if (tracks.length === 0) return [];

  /*
   * ONE track per edge, coloured by its worst kind.
   *
   * There used to be one per traffic kind, riding parallel: reads on the line
   * and writes offset beside it, with their own weave and their own speed so
   * the two trains never settled into a striped ribbon. That machinery existed
   * because two edges between one pair were INDISTINGUISHABLE — true while
   * every edge was a bow between the same two points, and false since anchors
   * went to four sides.
   *
   * It cost more than it said. The offset gave the write track nowhere to end,
   * so only the read track ever reached the arrowhead; tapering it back to the
   * centre put a CURVE into an orthogonal edge, which is the one thing
   * orthogonal exists to remove. An edge that carries both and wants to say so
   * is two edges now, which Phase 45 measured as costing the
   * solver nothing at all.
   *
   * Worst-kind colouring keeps the one property the split had that mattered: a
   * cache edge whose writes are timing out while its reads sail through still
   * reads as troubled rather than reporting a blended average.
   */
  const worst = tracks.reduce((left, right) =>
    LEVEL_RANK[trackLevel(right)] > LEVEL_RANK[trackLevel(left)] ? right : left,
  );

  return [{ colour: trackColour(worst) }];
};

/** Failing beats degraded beats healthy — the ranking the whole board paints with. */
const LEVEL_RANK: Record<ReturnType<typeof trackLevel>, number> = {
  healthy: 0,
  degraded: 1,
  failing: 2,
};

/**
 * The three curve points, shifted perpendicular to the chord.
 *
 * A translated quadratic rather than a true parallel curve. The error is where
 * it does not matter: at the apex the tangent IS the chord direction, so the
 * separation is exactly the offset, narrowing to `offset · cos θ` toward the
 * ends where the tangent diverges most. A true offset curve would mean sampling
 * and displacing along per-point normals, which is a change to
 * `strokeFlowDashes` to buy a difference of a pixel or two in the middle of an
 * edge.
 */

/** How much a corner is rounded, in world units, before the zoom is applied. */
const CORNER_RADIUS = 10;

/** How many points approximate each rounded corner. */
const CORNER_SAMPLES = 5;

/**
 * The same polyline with its corners rounded, as POINTS.
 *
 * **One path, two readers, and that is the whole reason it exists.** The stroke
 * used to round its corners with `arcTo` while the flow dashes walked the raw
 * polyline — so the line curved through a turn and the dots cut it square, and
 * at every corner on the board the traffic left the pipe it was supposedly
 * inside. Two derivations of one shape, disagreeing exactly where the shape is
 * interesting.
 *
 * A quadratic through each corner, sampled: the control point is the vertex
 * itself, which is what makes the curve touch both legs tangentially. The radius
 * is clamped to half of the shorter leg, so a short stub gets a tighter corner
 * rather than an arc that overshoots into the next one.
 *
 * A bow arrives here as 25 near-collinear samples where every corner is
 * effectively straight, so it comes back out as the curve it always was.
 */
const roundedPath = (points: readonly Point[], radius: number): Point[] => {
  if (points.length < 3 || radius <= 0) return [...points];

  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return [...points];

  const corners = points.slice(1, -1).flatMap((corner, index) => {
    const previous = points[index];
    const next = points[index + 2];
    if (!previous || !next) return [corner];

    const into = { x: corner.x - previous.x, y: corner.y - previous.y };
    const leaving = { x: next.x - corner.x, y: next.y - corner.y };
    const intoLength = Math.hypot(into.x, into.y) || 1;
    const leavingLength = Math.hypot(leaving.x, leaving.y) || 1;
    const reach = Math.min(radius, intoLength / 2, leavingLength / 2);

    const from = {
      x: corner.x - (into.x / intoLength) * reach,
      y: corner.y - (into.y / intoLength) * reach,
    };
    const to = {
      x: corner.x + (leaving.x / leavingLength) * reach,
      y: corner.y + (leaving.y / leavingLength) * reach,
    };

    return Array.from({ length: CORNER_SAMPLES + 1 }, (_, step) => {
      const t = step / CORNER_SAMPLES;
      const inverse = 1 - t;

      return {
        x: inverse * inverse * from.x + 2 * inverse * t * corner.x + t * t * to.x,
        y: inverse * inverse * from.y + 2 * inverse * t * corner.y + t * t * to.y,
      };
    });
  });

  return [first, ...corners, last];
};

/** The path as a stroked line. Corners are already in the points. */
const strokePath = (graphics: Graphics, points: readonly Point[]): void => {
  const first = points[0];
  if (!first) return;

  graphics.moveTo(first.x, first.y);
  points.slice(1).forEach((point) => {
    graphics.lineTo(point.x, point.y);
  });
};

/** How big an end handle is drawn, in screen pixels. Matches an edge mark. */
const END_HANDLE_RADIUS = 6;

/**
 * The two ends of every edge in placement, as something to grab.
 *
 * Drawn LAST so they sit over the lines and the cards they touch — which is
 * also the order the hit test assumes, since a handle sits on its card's own
 * boundary and a node that won the pointer would make it unreachable.
 */
const renderSegmentHandles = (
  graphics: Graphics,
  projector: Projector,
  design: Design,
  attachments: ReadonlyMap<string, EdgeAttachment>,
  selected: ReadonlySet<string>,
): void => {
  selected.forEach((edgeId) => {
    const attachment = attachments.get(edgeId);
    if (!attachment) return;

    segmentHandles(attachment, design.routes?.[edgeId]?.via ?? [], projector).forEach(
      ({ at, isHorizontal }) => {
        const screen = projector.project(at);
        const [half, thin] = [BEND_HANDLE_RADIUS * 2, BEND_HANDLE_RADIUS * 0.6];

        /*
         * A bar ACROSS the segment, which is the axis a drag moves it along.
         *
         * A disc was the first shape and said nothing: every handle looked the
         * same, and none of them showed that a horizontal segment only moves up and
         * down. The bar is the constraint drawn — it lies across the line, so
         * the way it points is the way it goes.
         */
        graphics
          .roundRect(
            screen.x - (isHorizontal ? thin : half),
            screen.y - (isHorizontal ? half : thin),
            (isHorizontal ? thin : half) * 2,
            (isHorizontal ? half : thin) * 2,
            thin,
          )
          .fill({ color: PALETTE.field })
          .stroke({ color: PALETTE.nodeSelected, width: 1.5 });
      },
    );
  });
};

/**
 * The two ends of a selected edge, saying which one the router still decides.
 *
 * **A FLOATING end is hollow; a FIXED end is solid.** An end with no declared
 * side floats — the router picks which side it leaves by, and will pick again
 * the moment the board changes. An end with one is fixed where it was put. They
 * behave oppositely under every edit and are otherwise drawn identically, which
 * is `PLACEMENT.md`'s P3: nothing invisible decides behaviour.
 *
 * **Borrowed from draw.io, which draws the same distinction on the same
 * gesture** — their floating end is a circle and their fixed end a cross, both
 * shown while an edge is selected. What is not borrowed is the colour: they use
 * blue against green, and here the port's colour already says IN against OUT,
 * so a recoloured end would collide with the thing beneath it. Fill is free, so
 * fill is the channel.
 *
 * **On selection only, and that is a deliberate narrowing of E13**, which asks
 * to see this without clicking anything. The board-wide version was built and
 * removed: at one mark per pinned end it competed with the crest and the badges
 * for a card's edge, and the two ends are not symmetrical enough to draw the
 * same way — a `from` end has a port disc to restate and a `to` end has an
 * arrowhead that must not be touched. What survives is the question a reader
 * asks WHILE editing one edge. The question they ask at rest — which of these
 * did I place? — is still unanswered, and `PLACEMENT.md` records that.
 */
const renderEndHandles = (
  graphics: Graphics,
  projector: Projector,
  design: Design,
  attachments: ReadonlyMap<string, EdgeAttachment>,
  placing: ReadonlySet<string>,
): void => {
  placing.forEach((edgeId) => {
    const attachment = attachments.get(edgeId);
    if (!attachment) return;

    const route = design.routes?.[edgeId];
    const ends = [
      { isFixed: route?.from?.side !== undefined, at: attachment.from },
      { isFixed: route?.to?.side !== undefined, at: attachment.to },
    ];

    ends.forEach(({ isFixed, at }) => {
      const screen = projector.project(at);

      /*
       * SHAPE, not fill.
       *
       * Fill was tried and is not enough: `--canvas-edge-fixed` resolves to the
       * same cyan as the handle's own stroke, so a filled handle is a uniform
       * disc sitting on a cyan line, and it was missed by somebody looking for
       * it. That is the second time a mark for this failed the same way — the
       * bar is legible to a reader who is LOOKING, and quiet is bought by the
       * mark being rare rather than by it being faint.
       *
       * Square against round is the widest contrast the edge vocabulary has
       * left. A disc is a port and an edge badge; a bar across the line is a
       * bend handle and means the opposite of held. It also borrows from the
       * card language, where the square corner is the fixed thing.
       */
      const size = END_HANDLE_RADIUS + (isFixed ? 1 : 0);

      if (isFixed) graphics.rect(screen.x - size, screen.y - size, size * 2, size * 2);
      else graphics.circle(screen.x, screen.y, size);

      graphics
        .fill({ color: isFixed ? PALETTE.edgeFixed : PALETTE.field })
        .stroke({ color: PALETTE.field, width: 2 });
    });
  });
};

/**
 * A collar on every PINNED end, so a route somebody chose does not look like
 * one the router chose.
 *
 * **The story is E13 and the reason is P3.** An edge the router placed will be
 * re-placed the moment the board changes; a pinned one is held where it was put.
 * They behave oppositely under every edit and, without this, they are drawn
 * identically — so `PLACEMENT.md` §1 reconciles P1 against P2 in exactly one
 * move, by making the pin VISIBLE, and that move is this mark.
 *
 * **Quiet by arithmetic rather than by styling.** A drawn board pins about one
 * edge in seven, so a board carries two or three of these; the corpus pins one
 * in thirty. That is what lets the mark be always-on without decorating
 * anything, and it is why 51.2 — a drag no longer pins by default — is what made
 * this affordable rather than what made it unnecessary.
 *
 * **A ring around the port rather than a tick beside it.** The first candidate
 * was a two-pixel tick in the card's own outline colour a few units out from the
 * anchor, and it was quiet enough that its own author read two screenshots as
 * identical and recorded the wrong conclusion. A mark that can be missed by
 * somebody looking FOR it fails E13 twice over. The ring sits ON the port disc,
 * concentric with a mark the reader already tracks, so it reads as a state of
 * that port rather than as a fifth thing on the board.
 */
/**
 * Edges as curves, bowed toward the viewer.
 *
 * A straight line between two nodes on a pitched plane reads as a line *on*
 * the plane, which is right — but two edges between the same pair then sit on
 * top of each other. The bow is what separates them, and it also gives the
 * arrowhead somewhere unambiguous to point.
 */
export const renderEdges = (
  graphics: Graphics,
  projector: Projector,
  design: Design,
  byId: Map<string, RenderableNode>,
  selected: ReadonlySet<string>,
  /** Segment ids whose `kind` is `write`. Empty is a read-only workload. */
  writeSegmentIds: ReadonlySet<string>,
  /** The marks each edge draws, in row order. The hit test is handed the same map. */
  edgeMarks: ReadonlyMap<string, readonly EdgeMarkKind[]>,
  /** The worst finding naming each edge, already ranked. Empty is a clean design. */
  findingByEdge: ReadonlyMap<string, Finding>,
  /** The chain the system's p99 waits on, walked from the workload's sources. */
  criticalEdges: ReadonlySet<string>,
  /**
   * The edge whose end is being held, if any. Its own line is not drawn — the
   * pending one has taken its place, and drawing both would show the old
   * connection beside the one being aimed.
   */
  reconnecting: string | undefined,
  /**
   * Whether edge controls are drawn at all.
   *
   * Off in Edit, where the board is read-only as geometry. It has to be here
   * rather than only in the hit test: a handle drawn on a board that will not
   * move is a control that does nothing.
   */
  drawsControls: boolean,
  solution?: SolveResult,
  elapsedSeconds = 0,
): void => {
  graphics.clear();

  const lookup = (nodeId: string): EdgeEndpoint | undefined => {
    const renderable = byId.get(nodeId);
    return renderable
      ? { position: renderable.position, component: renderable.component }
      : undefined;
  };

  const attachments = resolveEdgeAnchors(design, lookup);

  design.edges.forEach((edge) => {
    if (edge.id === reconnecting) return;
    /*
     * The pending edge is drawn as the pending LINE, and only there.
     *
     * It lives in the provisional design so the cards either side of a drag
     * re-space around it — that is the whole reason that design exists — and
     * for as long as the design only existed while the loose end was over an
     * anchor, drawing it here landed on the same route the line took and the
     * two coincided exactly. Once the design started existing from the first
     * frame of a drag the two came apart, and the board drew the edge twice:
     * one to the anchor and one to the pointer, each with its own arrowhead.
     */
    if (edge.id === PENDING_EDGE) return;

    const attachment = attachments.get(edge.id);
    if (!attachment) return;

    const [startAnchor, endAnchor] = [attachment.from, attachment.to];
    // The apex stands in for "the middle of this edge" wherever a single point
    // is needed — the width, the track offsets — and it is on the path for both
    // styles, which the bow's control point never was. The ATTACHMENT goes with
    // it: without one this walks the default right-to-left shape, which put
    // `checkout.fan-out`'s `orders-ledger` marks 143 world units off their line.
    const bowPoint = edgeApexPoint(startAnchor, endAnchor, attachment);

    const screenPath = roundedPath(
      edgePath(startAnchor, endAnchor, attachment).map((point) => projector.project(point)),
      CORNER_RADIUS * projector.scaleAt(bowPoint),
    );
    const startScreen = screenPath[0] ?? projector.project(startAnchor);
    const endScreen = screenPath[screenPath.length - 1] ?? projector.project(endAnchor);
    const isSelected = selected.has(edge.id);
    const state = solution?.edges[edge.id];
    const width = Math.max(1, edgeWidth(state) * projector.scaleAt(bowPoint));
    const colour = edgeColour(isSelected, state);
    const alpha = edgeAlpha(state);

    /*
     * A HALO for the critical path, and for selection.
     *
     * Both used to be widths, which is what evicted the rate from that channel.
     * A halo is the right shape for a boolean: it is either there or it is not,
     * it scales with whatever width the rate chose, and it cannot be confused
     * with the line's own thickness because it sits outside it.
     */
    if (isSelected || criticalEdges.has(edge.id)) {
      strokePath(graphics, screenPath);
      graphics.stroke({
        color: isSelected ? PALETTE.nodeSelected : PALETTE.edge,
        width: width + Math.max(3, 5 * projector.scaleAt(bowPoint)),
        alpha: isSelected ? 0.35 : 0.22,
        cap: "round",
        join: "round",
      });
    }

    /*
     * The line always draws, and it is always SOLID now. The flow dashes ride
     * on top of it — a carrying edge rendered as dashes alone would flicker in
     * and out of existence as the gaps passed under it, and an edge is a fact
     * about the design whether or not anything is flowing down it.
     *
     * Async used to draw this line broken, and that encoding is gone because it
     * was measured and did not work. The flow train is 1.35× the width, twice
     * the opacity and moving, so it OCCLUDED the line across half its length;
     * in the gaps that were left, the async pattern was 67% ink, so what a
     * reader had to spot was a dim 7px gap appearing intermittently between
     * bright moving dashes — with the two periods, 21 and 23, beating against
     * each other so the coincidences drifted rather than holding still. (Those
     * figures are against the flow weave as it stood then; it is denser now,
     * which would only have buried the line further.)
     *
     * The damning part was the direction of the failure: async was legible on a
     * DEAD edge, where no flow train covers it, and invisible on a live one.
     * `mode` is a boolean, and it is now a disc — see `edgeBadges`.
     */
    strokePath(graphics, screenPath);
    graphics.stroke({ color: colour, width, alpha, cap: "round", join: "round" });

    /*
     * A dot where this edge LEAVES, and nothing where it arrives — the arrowhead
     * is already the mark at that end, and a disc under it turned the pair into
     * a circle with two spikes.
     *
     * Drawn per EDGE rather than per node, which is the only place the answer
     * exists: a side is chosen from where the other node sits and a slot from
     * which other edges chose that side, so a card cannot draw its own sockets
     * without knowing about every edge in the design. `portAnchors` still draws
     * the candidate ports during a drag, when a reader needs to see where an
     * edge COULD go rather than where the existing ones went.
     */
    graphics
      .circle(startScreen.x, startScreen.y, Math.max(2, PORT_RADIUS * projector.scaleAt(bowPoint)))
      .fill({
        color: isIdle(state) ? PALETTE.labelDim : PALETTE.portOut,
        alpha: isIdle(state) ? IDLE_ALPHA : 0.85,
      });

    // The traffic, coloured by what kind of traffic it is — which is a fact
    // about the FLOW, not about the pipe. The line underneath keeps hue for
    // amplification and selection, so nothing has to share a channel: a pipe is
    // neither a read nor a write, and what moves through it is one or both.
    // One rate for every edge, so this says only that traffic is moving. How
    // MUCH was here and left — `FLOW_SPEED` records the measurement that took it
    // out, and both node cards already print the figure.
    if (state && state.attemptedRps > 0) {
      drawnTracks(isSelected, flowTracks(state, writeSegmentIds)).forEach((track) => {
        strokeFlowDashes(graphics, screenPath, {
          /*
           * NEGATIVE, so the dashes travel source → target.
           *
           * `strokeFlowDashes` places a dash at `index * period - phase`, so a
           * rising phase walks every dash toward distance zero — the START of
           * the path. The flow has therefore been animating BACKWARDS, and
           * nothing on the board could contradict it: the arrowhead that
           * disagrees was drawn at the port anchor, under the port disc, on
           * every edge. Two bugs holding each other up.
           */
          phase: -elapsedSeconds * FLOW_SPEED,
          color: track.colour,
          width: width * 1.35,
          // Clear of the arrowhead, which is drawn after this and is opaque.
          // `cos` because the barbs reach back along the shaft, not across it.
          trimEnd: ARROWHEAD_SIZE * Math.cos(ARROWHEAD_SPREAD) * projector.scaleAt(bowPoint),
        });
      });
    }

    /*
     * The arrowhead sits ON the anchor, which is the card's own edge.
     *
     * It was briefly inset by a port radius, to clear a disc drawn at that
     * point — and then the disc went, because an arrow and a dot at one end
     * drew a circle with spikes. The inset outlived the thing it was clearing
     * and read as an arrow floating short of the card it points at.
     *
     * **Drawn AFTER the flow**, which is the third thing to go wrong at this one
     * spot: with the arrow before the dashes, the traffic painted straight over
     * it and the line showed through the head. Two marks at one point, and
     * whichever is drawn second wins — the arrow is the one that has to.
     *
     * The original bug is still worth knowing: this used to be drawn with the
     * port disc STILL present, and `nodes` is added to the world after `edges`,
     * so the arrow was underneath it on every edge on the board.
     */
    const approach = screenPath[screenPath.length - 2] ?? startScreen;

    renderArrowhead(graphics, {
      tip: endScreen,
      // The path's final segment, which is its tangent at the tip for any shape.
      towards: approach,
      size: ARROWHEAD_SIZE * projector.scaleAt(bowPoint),
      colour,
    });
  });

  // After every line, not inside the loop: one edge's disc must not end up under
  // the next edge's dashes where the two cross.
  edgeBadges(design, byId, edgeMarks, findingByEdge).forEach(({ colour, anchor }) => {
    renderEdgeBadge(graphics, projector.project(anchor), colour, projector.scaleAt(anchor));
  });

  /*
   * Not the edge being HELD, whose line is already hidden.
   *
   * Its handles are computed from the route it still has in the document, so
   * they stayed pinned to a shape that is no longer drawn — a scatter of bars
   * and discs hanging in empty space while the line they belong to was
   * somewhere else entirely. Whatever is being dragged has one mark, which is
   * the pending line.
   */
  const controlled = new Set([...selected].filter((edgeId) => edgeId !== reconnecting));

  // Bends first, so an end handle sitting near one is the mark on top — it is
  // the control with somewhere else to go, and the hit test prefers it too.
  if (!drawsControls) return;

  renderSegmentHandles(graphics, projector, design, attachments, controlled);
  renderEndHandles(graphics, projector, design, attachments, controlled);
};

/** One disc on an edge: which edge, which kind, what colour, and where. */
export interface EdgeBadge {
  /** The EDGE's id. Half the pool key for the icon, and what a hover reports. */
  id: string;
  kind: EdgeMarkKind;
  /** The disc's fill. The icon knocked out of it is always `errorGlyph`. */
  colour: number;
  /** Set only for a `"finding"` entry — `findingIcon` needs it to pick a shape. */
  severity?: Severity;
  /** World space, on the curve. */
  anchor: Point;
}

/**
 * Every disc an edge is carrying, as data.
 *
 * Three readers need this and they must agree to the world unit: the discs drawn
 * here, the icons `board-view` knocks out of them, and the rectangle
 * `hover-target` hands a tooltip. A function they all call is what makes that
 * structural rather than three files staying in step by hand — and the POINTS
 * come from `edgeMarkPoint`, which `picking` uses too, so painter and pointer
 * cannot disagree either.
 *
 * An edge can carry both at once. They sit at different `t` on the curve —
 * `edge-geometry` says why a row at one point was rejected — so neither has to
 * know about the other.
 *
 * `byId` rather than the design's positions, because a node behind the camera is
 * absent from it: an edge with no visible end draws nothing, so it carries no
 * badge either.
 */
export const edgeBadges = (
  design: Design,
  byId: Map<string, RenderableNode>,
  edgeMarks: ReadonlyMap<string, readonly EdgeMarkKind[]>,
  findingByEdge: ReadonlyMap<string, Finding>,
): EdgeBadge[] => {
  const lookup = (nodeId: string): EdgeEndpoint | undefined => {
    const renderable = byId.get(nodeId);
    return renderable
      ? { position: renderable.position, component: renderable.component }
      : undefined;
  };

  const attachments = resolveEdgeAnchors(design, lookup);

  return design.edges.flatMap((edge) => {
    const badgeKinds = edgeMarks.get(edge.id) ?? [];
    if (badgeKinds.length === 0) return [];

    const attachment = attachments.get(edge.id);
    if (!attachment) return [];

    const [startAnchor, endAnchor] = [attachment.from, attachment.to];
    const findingSeverity = findingByEdge.get(edge.id)?.severity;

    // The INDEX is the slot, and it comes from the position in this list rather
    // than from the kind — which is what makes the row packed and what the hit
    // test indexes the same way.
    return badgeKinds.map((kind, index) => ({
      id: edge.id,
      kind,
      colour:
        kind === "finding" && findingSeverity !== undefined
          ? themeColour(SEVERITY_COLOUR[findingSeverity])
          : themeColour(MODE_COLOUR),
      // `exactOptionalPropertyTypes` refuses an explicit `undefined` — omitted rather than
      // set when this is not a finding badge, or the finding somehow carries no severity.
      ...(kind === "finding" && findingSeverity !== undefined ? { severity: findingSeverity } : {}),
      anchor: edgeMarkCentre(startAnchor, endAnchor, index, attachment),
    }));
  });
};

/**
 * The disc that says a rule fired on this edge.
 *
 * ── Why a disc and not the sentence ──────────────────────────
 *
 * The title was drawn on the board first, as a chip at this same point, and it
 * was measured out rather than argued out: "Waiting indefinitely on something
 * saturated" lays out at about 185 world units, and the gap between the two
 * nodes it was drawn between is 188. The chip was as wide as the edge it
 * labelled, so both cards overlapped it and the sentence was legible only in
 * its middle third. Wrapping it bounds the width and does not fix the shape of
 * the problem: a paragraph is not a thing a board can carry at every edge a
 * rule fires on, and a tool whose posture is that advisory must not nag has no
 * business printing one per edge.
 *
 * So the disc says THAT, the colour says how bad, and the hover says which. That
 * is the same division the status badge row under a card already uses, which
 * means it is one thing to learn rather than two.
 *
 * ── Why it sits last ────────────────────────────────────────
 *
 * One `Graphics`, so order is call order, and the mark has to cover the dash
 * train rather than have it run over the top. It is drawn per edge here instead
 * of in a second pass because at the middle of a curve nothing else lands: two
 * discs can only collide if two edges cross.
 */
const renderEdgeBadge = (
  graphics: Graphics,
  centre: Point,
  colour: number,
  scale: number,
): void => {
  graphics
    .circle(centre.x, centre.y, Math.max(3.5, EDGE_BADGE_RADIUS * scale))
    .fill({ color: colour, alpha: 0.95 })
    // Ringed in the FIELD colour, not the edge's: the ring is what separates the
    // disc from the line running under it, and it is the same trick the status
    // badges use to sit in a row without reading as one blob.
    .stroke({ color: PALETTE.field, width: Math.max(0.8, 1.6 * scale), alpha: 0.95 });
};

/**
 * Length of the barbs, in world units.
 *
 * Was 9, chosen when the head was drawn under the port disc and so never seen
 * at any zoom. Against a 192-unit card it read as a tick rather than as an
 * arrow the moment it became visible.
 */
const ARROWHEAD_SIZE = 15;

/**
 * Half-angle between the shaft and each barb. `π / 6` is 30°.
 *
 * It was `π / 2.5` — 72°, a 144° chevron so flat it reads as a wing rather than
 * as a direction. That went unnoticed for as long as it did because the head was
 * drawn AT the port anchor, under the port disc, on every edge on the board;
 * nobody had seen one. Insetting it made the shape visible and the shape was
 * wrong.
 */
const ARROWHEAD_SPREAD = Math.PI / 6;

interface Arrowhead {
  tip: Point;
  /** A point the arrow is coming FROM; only the direction to `tip` is used. */
  towards: Point;
  size: number;
  colour: number;
}

/** Screen space, so it keeps its shape wherever on the plane the edge lands. */
const renderArrowhead = (graphics: Graphics, { tip, towards, size, colour }: Arrowhead): void => {
  const angle = Math.atan2(tip.y - towards.y, tip.x - towards.x);
  const barb = (spread: number): Point => ({
    x: tip.x - size * Math.cos(angle + spread),
    y: tip.y - size * Math.sin(angle + spread),
  });

  const left = barb(-ARROWHEAD_SPREAD);
  const right = barb(ARROWHEAD_SPREAD);

  graphics
    .moveTo(tip.x, tip.y)
    .lineTo(left.x, left.y)
    .lineTo(right.x, right.y)
    .closePath()
    // Opaque. It sits on the busiest point of an edge — the dashes end here,
    // the card starts here — and a mark that lets any of that through reads as
    // a smudge rather than as a direction.
    .fill({ color: colour, alpha: 1 });
};
