import type { NodeStatus } from "@/shared/lib/primitives";

/**
 * The two ways the inspector says a status out loud.
 *
 * `NodeStatus` is one word for what a node is doing, and a panel needs it in
 * one of two grammatical positions — as a noun beside a number ("Saturated ·
 * 320%") or as a verb in a sentence about the future ("the store saturates at
 * 4×"). Both are keyed on the enum rather than written as a switch, so adding a
 * seventh status fails to compile here rather than rendering `undefined`.
 */
export const STATUS_LABEL: Record<NodeStatus, string> = {
  idle: "Idle",
  healthy: "Healthy",
  queueing: "Queueing",
  saturated: "Saturated",
  shedding: "Shedding",
  down: "Down",
};

export const STATUS_VERB: Record<NodeStatus, string> = {
  idle: "goes idle",
  healthy: "stays healthy",
  queueing: "starts queueing",
  saturated: "saturates",
  shedding: "starts shedding",
  down: "goes down",
};
