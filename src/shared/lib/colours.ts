import type { BadgeLevel } from "@/board/node-badges";
import type { NodeStatus } from "kzkt/primitives";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Severity } from "kzkt/registry/rule";

/**
 * What colour means what, as theme tokens rather than values.
 *
 * Nothing here holds a colour any more. A status, a severity and a badge level
 * each name a token, and the two halves of the app resolve that name their own
 * way: the frame hands the browser a `var()` or wears a Tailwind class,
 * `render/theme.ts` hands Pixi an integer.
 *
 * That split is the point. This file used to hold 31 integers for the canvas
 * while `globals.css` held 23 hex strings for the frame, the two matched by
 * hand and drifting where nobody looked -- the label colour and
 * `--muted-foreground` were meant to be one idea and sat a factor of two apart
 * in contrast, which is how the app's explanatory prose ended up under the WCAG
 * bar while the board's identical role cleared it. Values live in
 * `globals.css` now, once.
 *
 * The REASONING stays here, because it is about meaning rather than about a
 * hex: why the ramp runs green to red, why `down` breaks it, why an async edge
 * is off the severity axis entirely. A token name cannot carry an argument.
 */

/**
 * A token as the class that paints it.
 *
 * Four maps because the property is part of the class -- `text-`, `bg-`,
 * `border-` and `ring-` cannot share one. That is the cost, and it buys the
 * colour going THROUGH the theme rather than around it: composable with `cn`,
 * and beatable by a later class when one needs to win, which an inline style
 * never is.
 *
 * Every class is written out. A name assembled from a variable -- `text-${tone}`
 * -- is a class Tailwind never generated, and these are read by its scanner
 * exactly as they are read here.
 *
 * The key is the TOKEN, not a status, because four separate questions -- how bad
 * is this node, this finding, this track, this badge -- all answer with a
 * position on one ramp. Keying on the answer keeps one set of these instead of
 * four that have to agree. `Record<Tone, string>` is what makes the four agree
 * with each OTHER: a token added to `Tone` fails to compile until all four paint
 * it.
 */
export type Tone =
  | "status-idle"
  | "status-healthy"
  | "status-queueing"
  | "status-shedding"
  | "status-saturated"
  | "status-down";

export const TEXT_TONE: Record<Tone, string> = {
  "status-idle": "text-status-idle",
  "status-healthy": "text-status-healthy",
  "status-queueing": "text-status-queueing",
  "status-shedding": "text-status-shedding",
  "status-saturated": "text-status-saturated",
  "status-down": "text-status-down",
};

export const BACKGROUND_TONE: Record<Tone, string> = {
  "status-idle": "bg-status-idle",
  "status-healthy": "bg-status-healthy",
  "status-queueing": "bg-status-queueing",
  "status-shedding": "bg-status-shedding",
  "status-saturated": "bg-status-saturated",
  "status-down": "bg-status-down",
};

export const BORDER_TONE: Record<Tone, string> = {
  "status-idle": "border-status-idle",
  "status-healthy": "border-status-healthy",
  "status-queueing": "border-status-queueing",
  "status-shedding": "border-status-shedding",
  "status-saturated": "border-status-saturated",
  "status-down": "border-status-down",
};

/**
 * `ui/toast.tsx` records the convention -- a ring, not a border, defines an edge
 * on a floating dark surface -- and the hover panels over the board need that
 * edge to carry a MEANING as well: the panel is keyed to the mark that raised
 * it. A ring also stops the edge costing a pixel of the panel's width.
 */
export const RING_TONE: Record<Tone, string> = {
  "status-idle": "ring-status-idle",
  "status-healthy": "ring-status-healthy",
  "status-queueing": "ring-status-queueing",
  "status-shedding": "ring-status-shedding",
  "status-saturated": "ring-status-saturated",
  "status-down": "ring-status-down",
};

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
  idle: "status-idle",
  healthy: "status-healthy",
  queueing: "status-queueing",
  shedding: "status-shedding",
  saturated: "status-saturated",
  down: "status-down",
} as const satisfies Record<string, Tone>;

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
 * What KIND of thing a node is, on its crest.
 *
 * Keyed on `ComponentDefinition.category`, which is an enum of exactly these four —
 * so this is total, and adding a fifth category fails to compile until it has a hue.
 * That is the whole reason the schema tightened from a free string: a typo'd category
 * used to become a component with no colour and no complaint.
 *
 * **Not keyed on the archetype**, which is the tempting shortcut and is wrong:
 * `cache.redis` is Storage and `cache.cdn` is Traffic & Edge, so one hue per archetype
 * hands the CDN the storage mauve.
 *
 * Four rather than fifteen because a hue has to be learnable to be worth reading, and
 * category is what predicts behaviour. Every one of them sits below the status ramp in
 * chroma and none is green, amber, orange or red — kind colour only works while it
 * cannot be mistaken for health, and the board already spends the warm end of the wheel
 * on trouble. UI Section 2.
 */
export const CATEGORY_COLOUR = {
  Compute: "canvas-category-compute",
  Storage: "canvas-category-storage",
  Async: "canvas-category-async",
  "Traffic & Edge": "canvas-category-traffic",
} as const satisfies Record<ComponentDefinition["category"], string>;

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
/**
 * A status with nothing to report, and therefore no colour to spend.
 *
 * `idle` was always this. `healthy` joined it once the edges stopped drawing
 * green: green said "this is working" on every card of every working board, and
 * a mark on everything marks nothing. Worse, it spent the channel that should
 * mean "look here" on the case that never needs looking at — the same argument
 * `statusBadgeGroups` already makes by drawing no badge at all when a node is
 * fine.
 *
 * The board's rule is one line now, and it holds on both halves: **a status
 * colour anywhere means something is wrong.** A healthy board carries none.
 */
export const isQuietStatus = (status: NodeStatus): boolean =>
  status === "healthy" || status === "idle";

export const TRACK_COLOUR = {
  healthy: STATUS_COLOUR.healthy,
  degraded: STATUS_COLOUR.queueing,
  failing: STATUS_COLOUR.saturated,
} as const satisfies Record<string, Tone>;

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
 * written to remove.
 *
 * That fix reached the board and stopped there, on the argument that the frame
 * is a different surface where the panel's dot never sits next to a badge. It
 * does: a finding's dot in the strip and the same finding's disc in an edge
 * tooltip are both frame, both on screen at once, and they were the two reds.
 * `--destructive` is `--status-saturated` now, so there is one ramp and the
 * frame is on it.
 */
export const SEVERITY_COLOUR: Record<Severity, Tone> = {
  error: STATUS_COLOUR.saturated,
  warn: STATUS_COLOUR.queueing,
  info: STATUS_COLOUR.idle,
};

/**
 * The colour of a badge LEVEL, and the only place a level becomes a hex value.
 *
 * It used to take a mark and sniff its label, which put the ramp's meaning in a
 * renderer and made a finding's colour a third case. `badgeLevel` answers the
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
export const BADGE_LEVEL_COLOUR: Record<BadgeLevel, Tone> = {
  down: STATUS_COLOUR.down,
  lost: STATUS_COLOUR.saturated,
  refused: STATUS_COLOUR.shedding,
  waiting: STATUS_COLOUR.queueing,
  quiet: STATUS_COLOUR.idle,
};
