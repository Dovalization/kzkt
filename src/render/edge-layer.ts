import { type Graphics } from "pixi.js";

import { resolveEdgeAnchors } from "@/board/edge-anchors";
import {
  EDGE_BADGE_RADIUS,
  edgeApexPoint,
  type EdgeEndpoint,
  edgeMarkCentre,
  edgePath,
} from "@/board/edge-geometry";
import { type EdgeMarkKind, type FlowTrack, flowTracks } from "@/board/edge-marks";
import { PORT_RADIUS } from "@/board/port-geometry";
import { type Point, type Projector } from "@/board/projection";
import { mixColour, MODE_COLOUR, SEVERITY_COLOUR, TRACK_COLOUR } from "@/shared/lib/colours";

import { FLOW_SPEED, strokeFlowDashes, WRITE_DASH, WRITE_SPEED_FACTOR } from "./flow-dashes";
import { PALETTE, themeColour } from "./theme";

import type { RenderableNode } from "./graph-layer";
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
 * Three widths, and the middle one is the first DATA ever on this channel.
 *
 * Width used to mean selection and zoom and nothing else. It is the only
 * geometric channel an edge has that is not already spent — hue is
 * amplification, a broken line is `mode: async`, dash colour is the traffic
 * segment — and it is the one that survives the ticker being stopped, which
 * matters because the board spends most of its life paused in edit mode.
 *
 * `critical` marks the chain the system's p99 is waiting on. A boolean is the
 * right tenant for a channel with three usable steps: the failure of the old
 * dash-speed encoding was an unbounded quantity in a bounded channel, and this
 * is the opposite of that mistake.
 *
 * Selection still wins, because knowing what you are about to edit beats
 * knowing how it behaves — the same precedence `edgeColour` uses.
 */
const EDGE_WIDTH = { base: 2, critical: 3.2, selected: 3.8 };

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
 * What colour an edge is, and the order of precedence is the argument.
 *
 * Selection wins, because knowing what you are about to edit beats knowing how
 * it is behaving — the same reasoning `renderNodes` uses for its outline. Below
 * that, amplification ramps toward the error colour: retries are the Phase 2
 * payoff and were visible only as faster dashes, which reads as "more traffic"
 * rather than as "the same traffic, sent repeatedly".
 */
const edgeColour = (isSelected: boolean, ramp: number): number =>
  isSelected ? PALETTE.nodeSelected : mixColour(PALETTE.edge, PALETTE.error, ramp);

/**
 * How solid the edge's own line is.
 *
 * A solved edge dims so the flow dashes read ON it rather than fighting it —
 * and that dimming used to be flat, which put the most consequential thing an
 * edge can say at the weakest presentation the board has. Amplification is the
 * Phase 2 payoff; it was delivered at 0.45 alpha underneath a segment colour
 * drawn at 0.95 and 1.35× the width. The channel carrying the least important
 * fact was the loudest one on the object.
 *
 * So opacity now rides the same ramp as the hue: an ordinary edge stays quiet
 * and out of the dashes' way, and one sending everything twice comes up to full
 * strength and turns red at the same time. Salience matches severity instead of
 * working against it.
 *
 * An UNSOLVED edge is fully opaque because nothing is drawn over it yet.
 */
const edgeAlpha = (state: EdgeState | undefined, ramp: number): number =>
  state ? 0.45 + 0.45 * ramp : 0.9;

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

const trackColour = (track: FlowTrack): number => themeColour(TRACK_COLOUR[trackLevel(track)]);

/**
 * How far a track sits off the curve, in world units.
 *
 * Reads run ON the line at zero, so a read-only edge is drawn exactly as it was
 * before there were tracks. Writes are the ones that appear.
 */
const WRITE_TRACK_OFFSET = 7;

/** One dash track: what colour, how far off the curve, which weave, how fast. */
interface DrawnTrack {
  colour: number;
  offset: number;
  pattern?: { length: number; gap: number };
  /** Multiplies the shared flow rate. Only the write track differs. */
  speed: number;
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
  if (isSelected) return [{ colour: PALETTE.nodeSelected, offset: 0, speed: 1 }];

  return tracks.map((track) => ({
    colour: trackColour(track),
    offset: track.kind === "write" ? WRITE_TRACK_OFFSET : 0,
    // Texture is what says WHICH track, because the other channels are spent —
    // colour is health on both, and "the outer one is writes" is a convention a
    // reader has to be told. A different weave they can just see.
    //
    // The speed difference is not a second encoding: it keeps the two trains
    // from settling into a fixed relationship, which is what would make them
    // group as one striped ribbon rather than read as two flows.
    ...(track.kind === "write" ? { pattern: WRITE_DASH, speed: WRITE_SPEED_FACTOR } : { speed: 1 }),
  }));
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
/**
 * A path shifted sideways, so two tracks on one edge run beside each other.
 *
 * Shifted along the CHORD's normal rather than each segment's own, which is
 * exact for a bow and an approximation for an elbow — a corner's two tracks
 * stay parallel instead of mitring. At this offset (a couple of world units)
 * the difference is invisible, and mitring a polyline properly is a joinery
 * problem this does not need to solve to draw a dash.
 */
const offsetPath = (
  points: readonly Point[],
  start: Point,
  end: Point,
  offset: number,
  taper: number,
): Point[] => {
  if (offset === 0) return [...points];

  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const span = Math.hypot(dx, dy) || 1;
  // The chord's normal, in SCREEN space — these are already projected points, so
  // the shift has to be too or it would scale with the zoom twice.
  const shift = { x: (-dy / span) * offset, y: (dx / span) * offset };

  /*
   * The offset TAPERS to nothing over the last stretch, so a track riding beside
   * the line arrives on it.
   *
   * Only the read track sits at offset zero, so only the read track met the
   * arrowhead; the write track ran parallel and stopped in mid-air beside it,
   * which reads as one flow terminating and another giving up. Both go to the
   * same place, and funnelling them into the one head is what says so.
   */
  const lengths = points.reduce<number[]>((run, point, index) => {
    const previous = points[index - 1];
    if (!previous) return [0];
    const last = run[run.length - 1] ?? 0;
    return [...run, last + Math.hypot(point.x - previous.x, point.y - previous.y)];
  }, []);
  const total = lengths[lengths.length - 1] ?? 0;

  return points.map((point, index) => {
    const remaining = total - (lengths[index] ?? 0);
    const fraction = taper > 0 ? Math.min(1, remaining / taper) : 1;

    return { x: point.x + shift.x * fraction, y: point.y + shift.y * fraction };
  });
};

/** How much a corner is rounded, in world units, before the zoom is applied. */
const CORNER_RADIUS = 10;

/**
 * A polyline, with its corners rounded.
 *
 * `arcTo` takes the corner and the point after it and fits the largest arc of
 * the given radius that touches both legs — so a short leg simply gets a
 * tighter corner rather than an arc that overshoots into the next one, which is
 * what a fixed `quadraticCurveTo` per vertex would do. A bow arrives here as 25
 * near-collinear samples, where every arc degenerates to a line and the result
 * is the curve it always was.
 */
const strokePath = (graphics: Graphics, points: readonly Point[], radius: number): void => {
  const first = points[0];
  if (!first) return;

  graphics.moveTo(first.x, first.y);

  points.slice(1, -1).forEach((corner, index) => {
    const next = points[index + 2];
    if (next) graphics.arcTo(corner.x, corner.y, next.x, next.y, radius);
  });

  const last = points[points.length - 1];
  if (last) graphics.lineTo(last.x, last.y);
};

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
    const attachment = attachments.get(edge.id);
    if (!attachment) return;

    const [startAnchor, endAnchor] = [attachment.from, attachment.to];
    // The apex stands in for "the middle of this edge" wherever a single point
    // is needed — the width, the track offsets — and it is on the path for both
    // styles, which the bow's control point never was.
    const bowPoint = edgeApexPoint(startAnchor, endAnchor);

    const screenPath = edgePath(startAnchor, endAnchor, attachment).map((point) =>
      projector.project(point),
    );
    const startScreen = screenPath[0] ?? projector.project(startAnchor);
    const endScreen = screenPath[screenPath.length - 1] ?? projector.project(endAnchor);
    const isSelected = selected.has(edge.id);
    const weight = isSelected
      ? EDGE_WIDTH.selected
      : criticalEdges.has(edge.id)
        ? EDGE_WIDTH.critical
        : EDGE_WIDTH.base;
    const width = Math.max(1, weight * projector.scaleAt(bowPoint));
    const state = solution?.edges[edge.id];
    const ramp = amplificationRamp(state);
    const colour = edgeColour(isSelected, ramp);
    const alpha = edgeAlpha(state, ramp);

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
    strokePath(graphics, screenPath, CORNER_RADIUS * projector.scaleAt(bowPoint));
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
      .fill({ color: PALETTE.portOut, alpha: 0.85 });

    // The traffic, coloured by what kind of traffic it is — which is a fact
    // about the FLOW, not about the pipe. The line underneath keeps hue for
    // amplification and selection, so nothing has to share a channel: a pipe is
    // neither a read nor a write, and what moves through it is one or both.
    // One rate for every edge, so this says only that traffic is moving. How
    // MUCH was here and left — `FLOW_SPEED` records the measurement that took it
    // out, and both node cards already print the figure.
    if (state && state.attemptedRps > 0) {
      drawnTracks(isSelected, flowTracks(state, writeSegmentIds)).forEach((track) => {
        strokeFlowDashes(
          graphics,
          offsetPath(
            screenPath,
            startScreen,
            endScreen,
            track.offset * projector.scaleAt(bowPoint),
            TRACK_TAPER * projector.scaleAt(bowPoint),
          ),
          {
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
            phase: -elapsedSeconds * FLOW_SPEED * track.speed,
            color: track.colour,
            width: width * 1.35,
            // Clear of the arrowhead, which is drawn after this and is opaque.
            // `cos` because the barbs reach back along the shaft, not across it.
            trimEnd: ARROWHEAD_SIZE * Math.cos(ARROWHEAD_SPREAD) * projector.scaleAt(bowPoint),
            ...(track.pattern ? { pattern: track.pattern } : {}),
          },
        );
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
      anchor: edgeMarkCentre(startAnchor, endAnchor, index),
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
/**
 * How far before the end an offset track rejoins the centre line, in world
 * units. A little more than the arrowhead is long, so the merge has finished by
 * the time the head begins.
 */
const TRACK_TAPER = 34;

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
