import type { TrafficClassKind } from "@/engine/schema";

/**
 * Board colours in one place, because a hex literal repeated across three
 * layers is a colour scheme nobody can change.
 */
export const PALETTE = {
  field: 0x0a0f1a,
  gridMajor: 0x38bdf8,
  gridMinor: 0x1f4a63,
  nodeFill: 0x132131,
  /**
   * The header band, a step lighter than the face it sits on.
   *
   * Lighter rather than darker because the band is the one part of a node that
   * never changes — a raised strip reads as the card's own chrome, where a
   * recessed one reads as a well that something is displayed in, which is what
   * the utilisation track below it actually is.
   */
  nodeHeader: 0x1b2e42,
  nodeStroke: 0x2b6c8f,
  nodeSelected: 0x7dd3fc,
  marquee: 0x38bdf8,
  stepperFill: 0x1c3348,
  stepperMark: 0x9fd8f2,
  portIn: 0x38bdf8,
  portOut: 0x7dd3fc,
  /**
   * An edge's neutral, and the colour of READ traffic moving along one.
   *
   * The two are one value on purpose: reads are the ordinary case, so a
   * read-only path looks exactly like a path with no class distinction at all.
   * Nothing new to learn until something other than a read shows up.
   */
  edge: 0x5eb3d6,
  /**
   * Write traffic. Magenta, and deliberately OFF the status ramp.
   *
   * Green-amber-orange-red is a severity axis, and a write is not a worse read
   * — it is a different thing, one a cache cannot absorb and a replica has to
   * agree about. Anything borrowed from that ramp would say "this path is in
   * trouble" on a perfectly healthy design.
   *
   * Equal red and blue puts it at pure magenta, which is what keeps it clear of
   * both `error` (a salmon red, same red channel and half the blue) and `down`
   * (a violet, same blue channel and half the red). Those are the two it would
   * otherwise be mistaken for on a thin dash.
   */
  edgeWrite: 0xd47ad4,
  label: 0xdbeafe,
  labelDim: 0x8fa9c4,
  /**
   * The unfilled part of a utilisation bar — near enough to the field colour to
   * read as a hole punched through the face.
   *
   * It used to be a half-step down from `nodeFill` and, with the header band
   * added above it, that stopped working: three values within a few points of
   * each other on one face, and the one that had to read as a WELL was the
   * least distinct of them. An 11% bar looked like a green chip floating on the
   * node rather than a meter with 89% left to go.
   */
  meterTrack: 0x070c15,
  /**
   * The gauge's fill. One colour at every level, because the gauge answers one
   * question: how full. It used to take the status colour, which made it answer
   * two — and status is already on the outline and now on a header glyph, so the
   * gauge was the third copy and the only one whose meaning was ambiguous.
   */
  gauge: 0x6fd3e8,
  /**
   * The failing badge, and the glyph knocked out of it.
   *
   * `--destructive` and `--destructive-foreground` to the digit. The board and
   * the chrome are two views of one number, and disagreeing about what red
   * means would make a reader check which surface they were looking at.
   */
  error: 0xe07070,
  errorGlyph: 0x0c0e1a,
} as const;

/**
 * The colour traffic of each kind draws in.
 *
 * Here rather than inside `edge-layer` because the workload panel is the LEGEND
 * for it, and a magenta dash means nothing until the class that produces it is
 * sitting beside the same magenta. One map, two readers. The alternative is a
 * board and its own legend drifting apart, which is worse than no legend — a
 * reader who has been told the wrong key stops trusting the channel.
 *
 * Keyed on `TrafficClassKind` rather than on a string, so adding a third kind
 * fails here, at the two places that would otherwise silently draw it as a read.
 */
export const FLOW_COLOUR: Record<TrafficClassKind, number> = {
  read: PALETTE.edge,
  write: PALETTE.edgeWrite,
};

/** A packed colour as CSS, for the chrome that has to agree with the canvas. */
export const toCssColour = (value: number): string => `#${value.toString(16).padStart(6, "0")}`;

/**
 * Blend two packed colours, `0` all `from` and `1` all `to`.
 *
 * Per channel on the raw bytes rather than through a colour space, because both
 * ends are already chosen to sit together and the midpoint only has to read as
 * "on the way" — this is a ramp along a two-point line, not a gradient anyone
 * will sample.
 */
export const mixColour = (from: number, to: number, amount: number): number => {
  const t = Math.min(1, Math.max(0, amount));
  const channel = (shift: number) => {
    const a = (from >> shift) & 0xff;
    const b = (to >> shift) & 0xff;
    return Math.round(a + (b - a) * t) << shift;
  };

  return channel(16) | channel(8) | channel(0);
};

/**
 * One colour per status, and the ramp is the point.
 *
 * Green through amber to red is the one encoding a reader does not have to be
 * taught, which matters more here than palette harmony: the whole milestone is
 * whether a database going red is legible at a glance. `down` breaks the ramp
 * deliberately — it is not the far end of "busy", it is a different kind of
 * thing, and colouring it darkest red would read as merely worse than
 * saturated.
 */
export const STATUS_COLOUR = {
  idle: 0x40566d,
  healthy: 0x34d399,
  queueing: 0xfbbf24,
  shedding: 0xfb923c,
  saturated: 0xf87171,
  down: 0x8b5cf6,
} as const;
