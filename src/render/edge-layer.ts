import { type Graphics } from "pixi.js";

import {
  EDGE_BADGE_RADIUS,
  edgeAnchorPoint,
  edgeControlPoint,
  type EdgeMarkKind,
  edgeMarkPoint,
} from "@/engine/edge-geometry";
import { type Point, type Projector } from "@/engine/projection";

import { FLOW_SPEED, INTERLEAVED_PHASE, strokeFlowDashes } from "./flow-dashes";
import { FLOW_COLOUR, mixColour, MODE_COLOUR, PALETTE, SEVERITY_COLOUR } from "./palette";

import type { DrawableNode } from "./graph-layer";
import type { EdgeState, Finding, Scene, SolveResult } from "@/engine/schema";

/**
 * Edges, their flow and their arrowheads.
 *
 * Split from `graph-layer` at the 500-line budget, along the seam that was
 * already there: nodes are quads traced on the ground plane and edges are
 * curves bowed off it, and the two share no drawing primitive — `traceRect`
 * belongs to one and the quadratic sampling to the other.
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
 * class — and it is the one that survives the ticker being stopped, which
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
 * it is behaving — the same reasoning `drawNodes` uses for its outline. Below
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
 * Phase 2 payoff; it was delivered at 0.45 alpha underneath a class colour drawn
 * at 0.95 and 1.35× the width. The channel carrying the least important fact was
 * the loudest one on the object.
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
 * Which kinds of traffic are actually MOVING on an edge.
 *
 * `Edge.carries` is a declaration and this is the consequence of it: a class the
 * edge does not carry contributes no rate, so reading the solver's per-class
 * breakdown answers the same question and answers it about the traffic rather
 * than about the field. It also gets two cases right that set membership does
 * not — `carries` omitted means "all of them", and a class carried at zero rps
 * is not flowing.
 *
 * `writeClasses` rather than the workload, because that is the whole of what
 * this needs and `render/` should not know what a `WorkloadSpec` is. It is keyed
 * on `TrafficClass.kind`, so it survives a workload calling its class `writes`
 * or `mutations` — the same reason `cache.on-write-path` is keyed on kind and
 * not on a name.
 */
export interface FlowKinds {
  reads: boolean;
  writes: boolean;
}

export const flowKindsOf = (state: EdgeState, writeClasses: ReadonlySet<string>): FlowKinds => {
  // No breakdown is the single-class case, which is a read unless told otherwise
  // — the same default `TrafficClass.kind` itself takes.
  if (!state.byClass) return { reads: true, writes: false };

  return Object.entries(state.byClass).reduce<FlowKinds>(
    (kinds, [classId, rates]) =>
      rates.attemptedRps <= 0
        ? kinds
        : writeClasses.has(classId)
          ? { ...kinds, writes: true }
          : { ...kinds, reads: true },
    { reads: false, writes: false },
  );
};

/**
 * The dash trains to draw, in the order they are drawn.
 *
 * Selection collapses to one train, because two colours alternating is the
 * thing selection most needs to override — an interleaved edge is the busiest
 * an edge gets, and picking it out of a graph matters more than knowing what it
 * carries while you are already looking at its panel.
 */
const flowTrains = (isSelected: boolean, kinds: FlowKinds): { colour: number; phase: number }[] => {
  if (isSelected) return [{ colour: PALETTE.nodeSelected, phase: 0 }];

  return [
    ...(kinds.reads ? [{ colour: FLOW_COLOUR.read, phase: 0 }] : []),
    ...(kinds.writes ? [{ colour: FLOW_COLOUR.write, phase: INTERLEAVED_PHASE }] : []),
  ];
};

/**
 * Edges as curves, bowed toward the viewer.
 *
 * A straight line between two nodes on a pitched plane reads as a line *on*
 * the plane, which is right — but two edges between the same pair then sit on
 * top of each other. The bow is what separates them, and it also gives the
 * arrowhead somewhere unambiguous to point.
 */
export const drawEdges = (
  graphics: Graphics,
  projector: Projector,
  scene: Scene,
  byId: Map<string, DrawableNode>,
  selected: ReadonlySet<string>,
  /** Class ids whose `kind` is `write`. Empty is a read-only workload. */
  writeClasses: ReadonlySet<string>,
  /** The worst finding naming each edge, already ranked. Empty is a clean design. */
  findingByEdge: ReadonlyMap<string, Finding>,
  /** The chain the system's p99 waits on, walked from the workload's sources. */
  criticalEdges: ReadonlySet<string>,
  solution?: SolveResult,
  elapsedSeconds = 0,
): void => {
  graphics.clear();

  scene.edges.forEach((edge) => {
    const from = byId.get(edge.from.node);
    const to = byId.get(edge.to.node);
    if (!from || !to) return;

    const start = edgeAnchorPoint(from.position, from.component, "out", edge.from.port);
    const end = edgeAnchorPoint(to.position, to.component, "in", edge.to.port);
    const bow = edgeControlPoint(start, end);

    const startScreen = projector.project(start);
    const control = projector.project(bow);
    const endScreen = projector.project(end);
    const isSelected = selected.has(edge.id);
    const weight = isSelected
      ? EDGE_WIDTH.selected
      : criticalEdges.has(edge.id)
        ? EDGE_WIDTH.critical
        : EDGE_WIDTH.base;
    const width = Math.max(1, weight * projector.scaleAt(bow));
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
     * the opacity and moving, so it OCCLUDES the line across 48% of its length;
     * in the gaps that are left, the async pattern is 67% ink, so what a reader
     * had to spot was a dim 7px gap appearing intermittently between bright
     * moving dashes — with the two periods, 21 and 23, beating against each
     * other so the coincidences drifted rather than holding still.
     *
     * The damning part was the direction of the failure: async was legible on a
     * DEAD edge, where no flow train covers it, and invisible on a live one.
     * `mode` is a boolean, and it is now a disc — see `edgeBadgeMarks`.
     */
    graphics
      .moveTo(startScreen.x, startScreen.y)
      .quadraticCurveTo(control.x, control.y, endScreen.x, endScreen.y)
      .stroke({ color: colour, width, alpha, cap: "round" });

    // The traffic, coloured by what kind of traffic it is — which is a fact
    // about the FLOW, not about the pipe. The line underneath keeps hue for
    // amplification and selection, so nothing has to share a channel: a pipe is
    // neither a read nor a write, and what moves through it is one or both.
    // One rate for every edge, so this says only that traffic is moving. How
    // MUCH was here and left — `FLOW_SPEED` records the measurement that took it
    // out, and both node cards already print the figure.
    if (state && state.attemptedRps > 0) {
      const phase = elapsedSeconds * FLOW_SPEED;

      flowTrains(isSelected, flowKindsOf(state, writeClasses)).forEach((train) => {
        strokeFlowDashes(graphics, [startScreen, control, endScreen], {
          phase: phase + train.phase,
          color: train.colour,
          width: width * 1.35,
        });
      });
    }

    drawArrowhead(graphics, {
      tip: endScreen,
      // The curve's final tangent, which for a quadratic is control-to-end.
      towards: control,
      size: Math.max(6, ARROWHEAD_SIZE * projector.scaleAt(end)),
      colour,
    });
  });

  // After every line, not inside the loop: one edge's disc must not end up under
  // the next edge's dashes where the two cross.
  edgeBadgeMarks(scene, byId, findingByEdge).forEach(({ colour, anchor }) => {
    drawEdgeBadge(graphics, projector.project(anchor), colour, projector.scaleAt(anchor));
  });
};

/** One disc on an edge: which edge, which mark, what colour, and where. */
export interface EdgeBadgeMark {
  /** The EDGE's id. Half the pool key for the glyph, and what a hover reports. */
  id: string;
  kind: EdgeMarkKind;
  /** The disc's fill. The glyph knocked out of it is always `errorGlyph`. */
  colour: number;
  /** World space, on the curve. */
  anchor: Point;
}

/**
 * Every disc an edge is carrying, as data.
 *
 * Three readers need this and they must agree to the world unit: the discs drawn
 * here, the glyphs `board-view` knocks out of them, and the rectangle
 * `hover-target` hands a tooltip. A function they all call is what makes that
 * structural rather than three files staying in step by hand — and the POINTS
 * come from `edgeMarkPoint`, which `picking` uses too, so painter and pointer
 * cannot disagree either.
 *
 * An edge can carry both at once. They sit at different `t` on the curve —
 * `edge-geometry` says why a row at one point was rejected — so neither has to
 * know about the other.
 *
 * `byId` rather than the scene's positions, because a node behind the camera is
 * absent from it: an edge with no visible end draws nothing, so it can carry no
 * mark either.
 */
export const edgeBadgeMarks = (
  scene: Scene,
  byId: Map<string, DrawableNode>,
  findingByEdge: ReadonlyMap<string, Finding>,
): EdgeBadgeMark[] =>
  scene.edges.flatMap((edge) => {
    const from = byId.get(edge.from.node);
    const to = byId.get(edge.to.node);
    if (!from || !to) return [];

    const finding = findingByEdge.get(edge.id);
    // Async only. Sync is the schema's default and the ordinary case, and a mark
    // on every edge marks none of them — `asyncGlyph` carries that argument.
    const kinds: { kind: EdgeMarkKind; colour: number }[] = [
      ...(finding ? [{ kind: "finding" as const, colour: SEVERITY_COLOUR[finding.severity] }] : []),
      ...(edge.mode === "async" ? [{ kind: "async" as const, colour: MODE_COLOUR }] : []),
    ];
    if (kinds.length === 0) return [];

    const start = edgeAnchorPoint(from.position, from.component, "out", edge.from.port);
    const end = edgeAnchorPoint(to.position, to.component, "in", edge.to.port);

    return kinds.map(({ kind, colour }) => ({
      id: edge.id,
      kind,
      colour,
      anchor: edgeMarkPoint(kind, start, end),
    }));
  });

/**
 * The disc that says a rule fired on this edge.
 *
 * ── Why a mark and not the sentence ──────────────────────────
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
 * ── Why it sits after the arrowhead ──────────────────────────
 *
 * One `Graphics`, so order is call order, and the mark has to cover the dash
 * train rather than have it run over the top. It is drawn per edge here instead
 * of in a second pass because at the middle of a curve nothing else lands: two
 * discs can only collide if two edges cross, which the arrowheads already do.
 */
const drawEdgeBadge = (graphics: Graphics, centre: Point, colour: number, scale: number): void => {
  graphics
    .circle(centre.x, centre.y, Math.max(3.5, EDGE_BADGE_RADIUS * scale))
    .fill({ color: colour, alpha: 0.95 })
    // Ringed in the FIELD colour, not the edge's: the ring is what separates the
    // disc from the line running under it, and it is the same trick the status
    // badges use to sit in a row without reading as one blob.
    .stroke({ color: PALETTE.field, width: Math.max(0.8, 1.6 * scale), alpha: 0.95 });
};

const ARROWHEAD_SIZE = 9;

/** Half-angle between the shaft and each barb. `π / 2.5` is 72°. */
const ARROWHEAD_SPREAD = Math.PI / 2.5;

interface Arrowhead {
  tip: Point;
  /** A point the arrow is coming FROM; only the direction to `tip` is used. */
  towards: Point;
  size: number;
  colour: number;
}

/** Screen space, so it keeps its shape wherever on the plane the edge lands. */
const drawArrowhead = (graphics: Graphics, { tip, towards, size, colour }: Arrowhead): void => {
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
    .fill({ color: colour, alpha: 0.95 });
};
