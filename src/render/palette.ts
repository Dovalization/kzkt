/**
 * Board colours in one place, because a hex literal repeated across three
 * layers is a colour scheme nobody can change.
 */
export const PALETTE = {
  field: 0x0a0f1a,
  gridMajor: 0x38bdf8,
  gridMinor: 0x1f4a63,
  nodeFill: 0x132131,
  nodeStroke: 0x2b6c8f,
  nodeSelected: 0x7dd3fc,
  marquee: 0x38bdf8,
  stepperFill: 0x1c3348,
  stepperMark: 0x9fd8f2,
  portIn: 0x38bdf8,
  portOut: 0x7dd3fc,
  edge: 0x5eb3d6,
  label: 0xdbeafe,
  labelDim: 0x8fa9c4,
  /** The unfilled part of a utilisation bar. Darker than the node it sits on. */
  meterTrack: 0x0b1520,
  /**
   * Requests that failed. The chrome's `--destructive`, deliberately the same
   * value: the node face, the traffic bar's headline and the timeline's error
   * track are three views of one number, and a board that disagreed about what
   * red means would make the reader check which surface they were looking at.
   *
   * Distinct from `STATUS_COLOUR.saturated`, which is a node that is FULL. Full
   * and failing are neighbours and not the same thing — a shedder is full on
   * purpose and a caller of a dead dependency is failing while idle.
   */
  error: 0xe07070,
} as const;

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
