import { cva } from "class-variance-authority";

import type { BadgeLevel } from "@/board/node-badges";
import type { Severity } from "@/registry/rule";

/**
 * What colour means what, as theme tokens rather than values.
 *
 * Nothing here holds a colour any more. A status, a severity, a badge level and
 * a person's cursor each name a token, and the two halves of the app resolve
 * that name their own way: the frame hands the browser a `var()` or wears a
 * Tailwind class, `render/theme.ts` hands Pixi an integer.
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
 * A token as the class that paints it, as variants.
 *
 * `cva` rather than a lookup table, because this is the same shape `ui/badge.tsx`
 * already uses and it is what the library is for: one variant axis, every class
 * written out as a literal where Tailwind's scanner reads it. A class name
 * assembled from a variable is a class Tailwind never generated, and a `Record`
 * mapping token to class hides that risk behind an indirection.
 *
 * Three of them because the property is part of the class -- `text-`, `bg-` and
 * `border-` cannot share one axis. That is the cost, and it buys the colour
 * going THROUGH the theme rather than around it: composable with `cn`, and
 * beatable by a variant when one needs to win, which an inline style never is.
 *
 * The axis is the TOKEN, not a status, because four separate questions -- how
 * bad is this node, this finding, this track, this badge -- all answer with a
 * position on one ramp. Keying on the answer keeps one set of these instead of
 * four that have to agree.
 */
const TONE = {
  "status-idle": "",
  "status-healthy": "",
  "status-queueing": "",
  "status-shedding": "",
  "status-saturated": "",
  "status-down": "",
  "cursor-1": "",
  "cursor-2": "",
  "cursor-3": "",
  "cursor-4": "",
  "cursor-5": "",
} as const;

/** Every token these variants accept, so a caller cannot ask for a colour that has no class. */
export type Tone = keyof typeof TONE;

export const textTone = cva("", {
  variants: {
    tone: {
      "status-idle": "text-status-idle",
      "status-healthy": "text-status-healthy",
      "status-queueing": "text-status-queueing",
      "status-shedding": "text-status-shedding",
      "status-saturated": "text-status-saturated",
      "status-down": "text-status-down",
      "cursor-1": "text-cursor-1",
      "cursor-2": "text-cursor-2",
      "cursor-3": "text-cursor-3",
      "cursor-4": "text-cursor-4",
      "cursor-5": "text-cursor-5",
    },
  },
});

export const backgroundTone = cva("", {
  variants: {
    tone: {
      "status-idle": "bg-status-idle",
      "status-healthy": "bg-status-healthy",
      "status-queueing": "bg-status-queueing",
      "status-shedding": "bg-status-shedding",
      "status-saturated": "bg-status-saturated",
      "status-down": "bg-status-down",
      "cursor-1": "bg-cursor-1",
      "cursor-2": "bg-cursor-2",
      "cursor-3": "bg-cursor-3",
      "cursor-4": "bg-cursor-4",
      "cursor-5": "bg-cursor-5",
    },
  },
});

/**
 * The same colour as an outset ring, for floating chrome.
 *
 * `ui/toast.tsx` records the convention -- a ring, not a border, defines an
 * edge on a floating dark surface -- and the hover panels over the board need
 * that edge to carry a MEANING as well: the panel is keyed to the disc that
 * raised it. So this is `borderTone`'s colours on the property the convention
 * asks for, and it also stops the edge costing a pixel of the panel's width.
 */
export const ringTone = cva("", {
  variants: {
    tone: {
      "status-idle": "ring-status-idle",
      "status-healthy": "ring-status-healthy",
      "status-queueing": "ring-status-queueing",
      "status-shedding": "ring-status-shedding",
      "status-saturated": "ring-status-saturated",
      "status-down": "ring-status-down",
      "cursor-1": "ring-cursor-1",
      "cursor-2": "ring-cursor-2",
      "cursor-3": "ring-cursor-3",
      "cursor-4": "ring-cursor-4",
      "cursor-5": "ring-cursor-5",
    },
  },
});

export const borderTone = cva("", {
  variants: {
    tone: {
      "status-idle": "border-status-idle",
      "status-healthy": "border-status-healthy",
      "status-queueing": "border-status-queueing",
      "status-shedding": "border-status-shedding",
      "status-saturated": "border-status-saturated",
      "status-down": "border-status-down",
      "cursor-1": "border-cursor-1",
      "cursor-2": "border-cursor-2",
      "cursor-3": "border-cursor-3",
      "cursor-4": "border-cursor-4",
      "cursor-5": "border-cursor-5",
    },
  },
});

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
export const CURSOR_COLOURS = [
  "cursor-1",
  "cursor-2",
  "cursor-3",
  "cursor-4",
  "cursor-5",
] as const satisfies readonly Tone[];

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
export const cursorColourFor = (connectionId: string): Tone => {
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
export const badgeLevelColour = (level: BadgeLevel): Tone => LEVEL_COLOUR[level];

const LEVEL_COLOUR: Record<BadgeLevel, Tone> = {
  down: STATUS_COLOUR.down,
  lost: STATUS_COLOUR.saturated,
  refused: STATUS_COLOUR.shedding,
  waiting: STATUS_COLOUR.queueing,
  quiet: STATUS_COLOUR.idle,
};
