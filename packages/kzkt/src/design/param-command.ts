import { getNode } from "./lookup";

import type { Design } from "./design";
import type { Command } from "./history";
import type { Param } from "kzkt/registry/component";

export const normaliseParamCommand = (
  command: Extract<Command, { op: "setParam" }>,
  spec: Param | undefined,
  design: Design,
): Command | null => {
  // A missing spec is a stale key or an unknown component; free text is written
  // rather than defaulted. Both record what was asked for.
  if (spec === undefined || spec.kind === "text") return command;
  if (command.value !== spec.default) return command;

  const node = getNode(design, command.nodeId);
  const wasPresent = node?.params !== undefined && command.key in node.params;

  return wasPresent ? { op: "unsetParam", nodeId: command.nodeId, key: command.key } : null;
};
