import type { ChangeKind } from "@/workspace/status";

/**
 * git's own letters for what happened to a file.
 *
 * `A`, `M`, `D` rather than words, because they sit in front of a path in a
 * monospaced list and anyone reading a working tree here has read one
 * elsewhere. The tone carries the same meaning for anyone who has not.
 */
const CHANGE_MARK: Record<ChangeKind, string> = {
  added: "A",
  modified: "M",
  deleted: "D",
};

const CHANGE_TONE: Record<ChangeKind, string> = {
  added: "text-status-healthy",
  modified: "text-status-queueing",
  deleted: "text-destructive",
};

export { CHANGE_MARK, CHANGE_TONE };
