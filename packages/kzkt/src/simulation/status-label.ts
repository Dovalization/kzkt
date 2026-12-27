import type { NodeStatus } from "kzkt/primitives";

/**
 * A status as the board and a report of the command line name it. Keyed on the enum, so a new
 * status does not compile until it has a word.
 */
export const STATUS_LABEL: Record<NodeStatus, string> = {
  idle: "No traffic",
  healthy: "Healthy",
  queueing: "Thread pool full",
  limited: "Rate limited",
  saturated: "Saturated",
  shedding: "Shedding",
  down: "Down",
  failing: "Failing",
  unconverged: "Never settles",
  "retry-storm": "Retry storm",
};
