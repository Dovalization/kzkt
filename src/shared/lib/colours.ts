import type { BadgeLevel } from "@/board/node-badges";
import type { NodeStatus } from "kzkt/primitives";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Severity } from "kzkt/registry/rule";

/**
 * Every class is written out. A name assembled from a variable -- `text-${tone}`
 * -- is a class Tailwind never generated, and these are read by its scanner
 * exactly as they are read here.
 */
export type Tone =
  "status-idle" | "warning" | "status-shedding" | "status-saturated" | "status-down";

export const TEXT_TONE: Record<Tone, string> = {
  "status-idle": "text-status-idle",
  warning: "text-warning",
  "status-shedding": "text-status-shedding",
  "status-saturated": "text-status-saturated",
  "status-down": "text-status-down",
};

export const BACKGROUND_TONE: Record<Tone, string> = {
  "status-idle": "bg-status-idle",
  warning: "bg-warning",
  "status-shedding": "bg-status-shedding",
  "status-saturated": "bg-status-saturated",
  "status-down": "bg-status-down",
};

export const BORDER_TONE: Record<Tone, string> = {
  "status-idle": "border-status-idle",
  warning: "border-warning",
  "status-shedding": "border-status-shedding",
  "status-saturated": "border-status-saturated",
  "status-down": "border-status-down",
};

/** The colour itself, for a CSS value that a class cannot reach, such as a mix in a stylesheet. */
export const COLOUR_TONE: Record<Tone, string> = {
  "status-idle": "var(--color-status-idle)",
  warning: "var(--color-warning)",
  "status-shedding": "var(--color-status-shedding)",
  "status-saturated": "var(--color-status-saturated)",
  "status-down": "var(--color-status-down)",
};

/**
 * `ui/toast.tsx` records the convention -- a ring, not a border, defines an edge
 * on a floating dark surface -- and the hover panels over the board need that
 * edge to carry a MEANING as well: the panel is keyed to the mark that raised
 * it. A ring also stops the edge costing a pixel of the panel's width.
 */
export const RING_TONE: Record<Tone, string> = {
  "status-idle": "ring-status-idle",
  warning: "ring-warning",
  "status-shedding": "ring-status-shedding",
  "status-saturated": "ring-status-saturated",
  "status-down": "ring-status-down",
};

/** The outline of a floating window in a colour, at the strength that every window has. */
export const WINDOW_RING_TONE: Record<Tone, string> = {
  // A quiet status colours nothing.
  "status-idle": "ring-border",
  warning: "ring-warning/45",
  "status-shedding": "ring-status-shedding/45",
  "status-saturated": "ring-status-saturated/45",
  "status-down": "ring-status-down/45",
};

/**
 * Blend two packed colours, `0` all `from` and `1` all `to`.
 *
 * Per channel on the raw bytes rather than through a colour space, because both
 * ends are already chosen to sit together and the midpoint only has to read as
 * "on the way" — this is a ramp along a two-point line, not a gradient anyone
 * will sample.
 */
/** A place a design cannot go yet: a Git provider that is not connected, or has nowhere to write. */
export const UNAVAILABLE_PLACE_TEXT = "text-place-unavailable";

/** The name of the current one of several, in a menu or a list. */
export const CURRENT_CHOICE_TEXT = "text-current-choice";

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
 * Amber through orange to red is the one encoding a user does not have to be
 * taught, which matters more here than palette harmony: the whole milestone is
 * whether a database going red is legible at a glance. A full pool takes the
 * shedding orange, because it refuses what does not fit. `down` breaks the ramp
 * deliberately — it is not the far end of "busy", it is a different kind of
 * thing, and colouring it darkest red would read as merely worse than
 * saturated. `healthy` takes the idle slate: a status colour means something is
 * wrong, in the frame as on the board (UI.md §8.3).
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
  healthy: "status-idle",
  queueing: "status-shedding",
  limited: "status-shedding",
  shedding: "status-shedding",
  saturated: "status-saturated",
  down: "status-down",
  failing: "status-saturated",
  unconverged: "status-saturated",
  "retry-storm": "status-saturated",
} as const satisfies Record<NodeStatus, Tone>;

/**
 * An edge's MODE disc, and it is deliberately OFF the severity ramp.
 *
 * Async is not a worse sync — it is a different KIND of thing, and amber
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

export const CATEGORY_COLOUR = {
  external: "canvas-category-external",
  networking: "canvas-category-networking",
  compute: "canvas-category-compute",
  storage: "canvas-category-storage",
  messaging: "canvas-category-messaging",
} as const satisfies Record<ComponentDefinition["category"], string>;

/**
 * The same category hues as classes, for a frame surface that wears the crest of a component.
 * Written out in full, as the tone maps above are, so Tailwind generates each one.
 */
export const CATEGORY_BACKGROUND: Record<ComponentDefinition["category"], string> = {
  external: "bg-canvas-category-external",
  networking: "bg-canvas-category-networking",
  compute: "bg-canvas-category-compute",
  storage: "bg-canvas-category-storage",
  messaging: "bg-canvas-category-messaging",
};

/** The category hues as text, for the icon of a component that stands on its own. */
export const CATEGORY_TEXT: Record<ComponentDefinition["category"], string> = {
  external: "text-canvas-category-external",
  networking: "text-canvas-category-networking",
  compute: "text-canvas-category-compute",
  storage: "text-canvas-category-storage",
  messaging: "text-canvas-category-messaging",
};

/**
 * How the traffic on a track is FARING — plain, amber, red.
 *
 * The board's one encoding a user does not have to be taught, applied to the
 * flow rather than to the pipe. That distinction is the whole allocation: a pipe
 * does not have health, the requests going through it succeed or fail. It also
 * puts the signal on the brightest, thickest, moving element instead of the dim
 * line underneath — the same salience argument that moved amplification's
 * opacity onto its own ramp.
 *
 * Its red is the saturated node's red, and its amber is the chrome's `--warning`,
 * the amber of a warn issue. A track is drawn only when traffic is moving on it, so
 * "nothing flowing" is already "no track".
 */
/**
 * A status with nothing to report, and therefore no colour to spend.
 *
 * `idle` was always this. `healthy` joined it once the edges stopped drawing
 * green: green said "this is working" on every card of every working board, and
 * a mark on everything marks nothing. Worse, it spent the channel that should
 * mean "look here" on the case that never needs looking at — the same argument
 * `buildStatusBadgeGroups` already makes by drawing no badge at all when a node is
 * fine.
 *
 * The board's rule is one line now, and it holds on both halves: **a status
 * colour anywhere means something is wrong.** A healthy board carries none.
 */
export const isQuietStatus = (status: NodeStatus): boolean =>
  status === "healthy" || status === "idle";

export const TRACK_COLOUR = {
  healthy: STATUS_COLOUR.healthy,
  retrying: "warning",
  "storm-can-start": "warning",
  failing: STATUS_COLOUR.failing,
  "retry-storm": STATUS_COLOUR["retry-storm"],
} as const satisfies Record<string, Tone>;

/**
 * An issue and a fault of equal level share one colour, so they must be one
 * red.
 */
export const SEVERITY_COLOUR: Record<Severity, Tone> = {
  error: STATUS_COLOUR.saturated,
  warn: "warning",
  info: STATUS_COLOUR.idle,
};

/**
 * Amber, requests are WAITING. Orange, some are being REFUSED. Red, some are
 * being LOST. Slate, nothing is happening here at all. Violet is off the ramp on
 * purpose — `down` is not the far end of "busy", it is a different kind of
 * thing, and the darkest red would read as merely worse than saturated.
 *
 * An issue and a fault CAN share a colour and a group: a rule firing at
 * `error` and a node losing requests are both "red" in the one sense the ramp
 * encodes. The glyph is what separates them, not the hue.
 */
export const BADGE_LEVEL_COLOUR: Record<BadgeLevel, Tone> = {
  down: STATUS_COLOUR.down,
  lost: STATUS_COLOUR.saturated,
  refused: STATUS_COLOUR.shedding,
  waiting: "warning",
  quiet: STATUS_COLOUR.idle,
};
