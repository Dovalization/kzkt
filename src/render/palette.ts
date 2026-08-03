import type { NodeStatus, Severity, TrafficClassKind } from "@/engine/schema";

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
  /*
   * Brightened from 0x40566d, and the measurement is the argument.
   *
   * Against a deuteranope-agnostic luma, the other five statuses span 124 (`down`) to 191
   * (`queueing`), and idle sat at 82 — well below the whole family rather than at the quiet
   * end of it. On a field at luma 15 that read as a smudge, and the badge knocks a glyph out
   * of the disc in `errorGlyph` at luma 15 too, so a dark mark on a dark disc had nothing to
   * separate it.
   *
   * 161 puts it mid-band: unmistakably present, and still the only status on the ramp that
   * carries no warning, because it is a slate rather than a hue.
   */
  idle: 0x94a3b8,
  healthy: 0x34d399,
  queueing: 0xfbbf24,
  shedding: 0xfb923c,
  saturated: 0xf87171,
  down: 0x8b5cf6,
} as const;

/**
 * An edge's MODE disc, and it is deliberately OFF the severity ramp.
 *
 * Async is not a worse sync — it is a different thing, the same argument
 * `edgeWrite` makes for a write not being a worse read. Green through red is a
 * severity axis, and an async edge is a design decision rather than a problem;
 * a colour borrowed from that ramp would mark a deliberate choice as a fault.
 *
 * `STATUS_COLOUR.idle` is the board's one slate rather than a hue, which is what
 * "this is a kind, not a magnitude" needs. Bright enough to knock a glyph out of,
 * too — that is what the measurement raising it from 82 to 161 luma bought.
 */
export const MODE_COLOUR = STATUS_COLOUR.idle;

/**
 * How the traffic on a track is FARING — green, amber, red.
 *
 * The board's one encoding a reader does not have to be taught, applied to the
 * flow rather than to the pipe. That distinction is the whole allocation: a pipe
 * does not have health, the requests going through it succeed or fail. It also
 * puts the signal on the brightest, thickest, moving element instead of the dim
 * line underneath — the same salience argument that moved amplification's
 * opacity onto its own ramp.
 *
 * Taken from `STATUS_COLOUR` rather than invented, so an amber node and an amber
 * track are one colour. There is no neutral: a track is drawn only when traffic
 * is moving on it, so "nothing flowing" is already "no track".
 */
export const TRACK_COLOUR = {
  healthy: STATUS_COLOUR.healthy,
  degraded: STATUS_COLOUR.queueing,
  failing: STATUS_COLOUR.saturated,
} as const;

/**
 * How bad a FINDING is, which is not how loaded a node is.
 *
 * Taken from the chrome's tokens rather than from `STATUS_COLOUR`, and that is
 * the decision worth stating. The findings panel already marks severity with a
 * dot — `bg-destructive`, `bg-warning`, `bg-muted-foreground` — and a chip on
 * the board is the same claim about the same finding, so it takes the same
 * three colours. `globals.css` set that precedent from the other direction:
 * `--warning` is `STATUS_COLOUR.queueing` to the digit precisely so a warning
 * in the sidebar and an amber node on the board are one colour.
 *
 * This does put a second red on the board — `error` here against
 * `STATUS_COLOUR.saturated` on a node's fault badge. That is allowed, where the
 * two reds `statusBadgeColourFor` collapsed were not, and the difference is
 * meaning rather than distance: a fault badge's red is a MAGNITUDE on the
 * status ramp ("requests are being lost"), while this red is a SEVERITY ("this
 * is an error, not a warning"). The earlier defect was one meaning wearing two
 * reds. Two meanings may.
 */
export const SEVERITY_COLOUR: Record<Severity, number> = {
  error: PALETTE.error,
  warn: STATUS_COLOUR.queueing,
  /** `--muted-foreground`. The only chrome token with no canvas equivalent. */
  info: 0x627089,
};

/**
 * The colour of one mark in a node's status badge row.
 *
 * ONE definition, because the mark is a colour-coded channel and it is read on two
 * surfaces: the disc `graph-layer` draws on the board, and the icon and border of the
 * tooltip that names it. Two tables would drift, and a legend that disagrees with the
 * thing it explains is worse than no legend — a reader told the wrong key stops trusting
 * the channel entirely.
 *
 * A status takes its own ramp colour. That fixes a real defect rather than tidying one:
 * the disc used to come from `badgeColourFor`, which returns nothing for `idle` and fell
 * through to `error` — so a node with NO TRAFFIC was marked in the same red as a node
 * losing requests. "Nothing is flowing here" is not a fault.
 *
 * A failing node whose status is still `healthy` takes `error`, because that IS a fault
 * and `STATUS_COLOUR.healthy` would paint it green.
 *
 * ── What each colour MEANS ───────────────────────────────────
 *
 * The badges sit on the status ramp by how bad the thing is, so one key reads across both
 * kinds. Amber, requests are WAITING. Orange, some are being REFUSED. Red, some are being
 * LOST. Slate, nothing is happening here at all. Violet is off the ramp on purpose — `down`
 * is not the far end of "busy", it is a different kind of thing, and the darkest red would
 * read as merely worse than saturated.
 *
 * A status badge and a fault badge CAN share a colour, and should: a shedding node shows an
 * orange status beside an orange `shed`, which is the state and its magnitude saying the
 * same thing twice. The glyph is what separates them, not the hue.
 *
 * `errors` therefore takes `STATUS_COLOUR.saturated` rather than `PALETTE.error`. Those are
 * two reds seven percent apart — 0xe07070 against 0xf87171 — which is an accident of two
 * palettes meeting rather than a distinction anyone could read. Red means requests are being
 * lost, whatever caused it, and it is one red.
 */
const MARK_COLOUR: Record<string, number> = {
  errors: STATUS_COLOUR.saturated,
  shed: STATUS_COLOUR.shedding,
  queued: STATUS_COLOUR.queueing,
};

export const statusBadgeColourFor = (mark: {
  label: string;
  status?: NodeStatus;
  failing?: boolean;
}): number => {
  // A failing node reads as `healthy` on `status`, and green would be a lie. Red, on the
  // same grounds as `errors`: requests are being lost.
  if (mark.status) return mark.failing ? STATUS_COLOUR.saturated : STATUS_COLOUR[mark.status];

  return MARK_COLOUR[mark.label] ?? STATUS_COLOUR.saturated;
};
