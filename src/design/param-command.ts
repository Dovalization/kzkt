import { nodeById } from "@/design/lookup";

import type { Design } from "./design";
import type { Command } from "./history";
import type { ParamSpec } from "@/registry/component";

/**
 * What a param edit should actually record, keeping params sparse (invariant 3).
 * The inspector shows an untouched param as its default, so re-picking the shown
 * option would otherwise dispatch a `setParam` carrying the registry's own value.
 *
 *   value ≠ default                  setParam, unchanged
 *   value = default, key absent      nothing; the edit was a no-op
 *   value = default, key present     unsetParam; the key has to actually go
 *
 * **Called at dispatch, deliberately not inside `applyCommand`.** Comparing
 * against a resolved default during replay would make the same log yield a
 * different design once that default moved underneath it.
 *
 * Pure, with the spec handed in: the registry lookup belongs to the caller.
 */
export const normaliseParamCommand = (
  command: Extract<Command, { op: "setParam" }>,
  spec: ParamSpec | undefined,
  design: Design,
): Command | null => {
  // A missing spec is a stale key or an unknown component; free text is written
  // rather than defaulted. Both record what was asked for.
  if (spec === undefined || spec.kind === "text") return command;
  if (command.value !== spec.default) return command;

  const node = nodeById(design, command.nodeId);
  const wasPresent = node?.params !== undefined && command.key in node.params;

  return wasPresent ? { op: "unsetParam", nodeId: command.nodeId, key: command.key } : null;
};
