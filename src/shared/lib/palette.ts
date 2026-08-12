import type { BadgeLevel } from "@/board/node-badges";
import type { Severity } from "@/registry/rule";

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
   * never changes — a raised strip reads as the card's own frame, where a
   * recessed one reads as a well that something is displayed in, which is what
   * the utilisation track below it actually is.
   */
  nodeHeader: 0x1b2e42,
  nodeStroke: 0x2b6c8f,
  nodeSelected: 0x7dd3fc,
  /**
   * A group's flat panel — behind its member nodes on the z = 0 plane, so it
   * has to read as a wash rather than a face. Between `field` and `nodeFill`
   * rather than matching either: brighter than the field it sits on, dimmer
   * than the nodes it sits behind, so the overlap never reads as a second
   * node. `nodeSelected` doubles as a group's selected stroke too — one
   * selection colour across the board, not a second one invented for a
   * second kind of thing.
   */
  groupFill: 0x101c2c,
  groupStroke: 0x2c5674,
  marquee: 0x38bdf8,
  stepperFill: 0x1c3348,
  stepperMark: 0x9fd8f2,
  portIn: 0x38bdf8,
  portOut: 0x7dd3fc,
  /**
   * An edge's own line — the pipe, not the traffic on it.
   *
   * It was also `FLOW_COLOUR.read`, one value on purpose so a read-only path
   * looked like a path with no segment distinction at all. That pairing is
   * gone: a track's colour is how its traffic is FARING now, and the kinds
   * are told apart by weave and position instead. This is only the line again.
   */
  edge: 0x5eb3d6,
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
   * the frame are two views of one number, and disagreeing about what red
   * means would make a reader check which surface they were looking at.
   */
  error: 0xe07070,
  errorGlyph: 0x0c0e1a,
} as const;

/** A packed colour as CSS, for the frame that has to agree with the canvas. */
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
 * One colour per person in a room, assigned by connection.
 *
 * **These are not separated from `STATUS_COLOUR` by hue, and cannot be.** That
 * ramp already occupies green, amber, orange, red and violet — most of the warm
 * space — so a set of people-colours that avoided all of it would be reduced to
 * the cyans, which is what the grid and every edge already are. What separates a
 * cursor from a status instead is that it MOVES, it sits where no node is, and
 * it carries a name chip. Hue only has to tell one person from another.
 *
 * Five rather than six for the same reason the status ramp is not eight: a sixth
 * that is nearly a fifth is worse than reuse. Past five, the assignment wraps and
 * the chip is what disambiguates — which is also the honest answer for viewers,
 * who are never told anybody's name (`visibleTo`) and so are always relying on
 * colour alone.
 */
export const CURSOR_COLOURS = [0xff79c6, 0xffa657, 0xf2e05e, 0x5ee89b, 0xb388ff] as const;

/**
 * Which colour a connection gets — stable for as long as the socket lives, and
 * deliberately keyed on `connectionId` rather than `userId` so one person's two
 * tabs are two cursors you can tell apart.
 *
 * A sum of code points rather than a real hash: the input is a UUID, the output
 * space is five, and nothing here needs avalanche behaviour. It must stay pure
 * and total, because the canvas and the roster both call it and a disagreement
 * would put someone's avatar in one colour and their pointer in another.
 */
export const cursorColourFor = (connectionId: string): number => {
  const total = [...connectionId].reduce(
    (sum, character) => sum + (character.codePointAt(0) ?? 0),
    0,
  );
  return CURSOR_COLOURS[total % CURSOR_COLOURS.length] ?? CURSOR_COLOURS[0];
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
 * Async is not a worse sync — it is a different KIND of thing, and green
 * through red is a severity axis. An async edge is a design decision rather than
 * a problem, so a colour borrowed from that ramp would mark a deliberate choice
 * as a fault. (The deleted `edgeWrite` made the same argument for a write not
 * being a worse read, back when segment had a colour at all.)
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
 * How bad a FINDING is, and it is a SUBSET of the status ramp rather than a
 * palette of its own.
 *
 * It was not. `error` took `--destructive` and `info` took `--muted-foreground`,
 * to match the dots in the findings panel, and the argument was that a fault
 * badge's red is a MAGNITUDE while a finding's is a SEVERITY — two meanings may
 * share a board.
 *
 * Grouping the badge row by level is what settled it against that. Once a
 * finding and a fault of equal level sit in one run, under one colour, "two
 * meanings" becomes two nearly-identical reds adjacent on one node — 0xe07070
 * beside 0xf87171 — which is the exact defect `statusBadgeColourFor` was
 * written to remove. Inside the board there is now ONE ramp, and the frame
 * keeps its own tokens: they are different surfaces, and the panel's dot never
 * sits next to a badge.
 */
export const SEVERITY_COLOUR: Record<Severity, number> = {
  error: STATUS_COLOUR.saturated,
  warn: STATUS_COLOUR.queueing,
  info: STATUS_COLOUR.idle,
};

/**
 * The colour of a badge LEVEL, and the only place a level becomes a hex value.
 *
 * It used to take a mark and sniff its label, which put the ramp's meaning in a
 * renderer and made a finding's colour a third case. `badgeLevelOf` answers the
 * "how bad" question in the engine now, where grouping and hit-testing also need
 * it, and this is the last step.
 *
 * ── What each colour MEANS ───────────────────────────────────
 *
 * Amber, requests are WAITING. Orange, some are being REFUSED. Red, some are
 * being LOST. Slate, nothing is happening here at all. Violet is off the ramp on
 * purpose — `down` is not the far end of "busy", it is a different kind of
 * thing, and the darkest red would read as merely worse than saturated.
 *
 * A finding and a fault CAN share a colour, and now share a group: a rule firing
 * at `error` and a node losing requests are both "red" in the one sense the ramp
 * encodes. The glyph is what separates them, not the hue.
 */
export const badgeLevelColour = (level: BadgeLevel): number => LEVEL_COLOUR[level];

const LEVEL_COLOUR: Record<BadgeLevel, number> = {
  down: STATUS_COLOUR.down,
  lost: STATUS_COLOUR.saturated,
  refused: STATUS_COLOUR.shedding,
  waiting: STATUS_COLOUR.queueing,
  quiet: STATUS_COLOUR.idle,
};
