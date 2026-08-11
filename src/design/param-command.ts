import type { Design } from "./design";
import type { Command } from "./history";
import type { ParamSpec } from "@/registry/component";

/**
 * What a param edit should actually record.
 *
 * Invariant 3 says params are sparse and a resolved default is never written
 * into a design. Nothing enforced that: the inspector renders an untouched
 * param as its default with no visual distinction, so re-picking the shown enum
 * option or retyping the shown number dispatched `setParam` with the registry's
 * own value. Because `params` is inside the content hash, that moved a design's
 * IDENTITY on an edit that changed nothing about it.
 *
 * Three cases, and the third is why an `unsetParam` command had to exist at all
 * — normalising cannot be expressed without one:
 *
 *   value ≠ default                  setParam, unchanged
 *   value = default, key absent      nothing; the edit was a no-op
 *   value = default, key present     unsetParam; the key has to actually go
 *
 * **Called at dispatch, deliberately not inside `applyCommand`.** Deleting a key
 * whenever its value equals the resolved default would make replay depend on the
 * registry version: the same log yields a different design once a default moves
 * underneath it, which Phase 16's owner revert cannot tolerate. Normalising here
 * happens once, at authoring time, and is baked into whichever command was
 * recorded. `docs/MILESTONE-15.md` step 0 has the full argument.
 *
 * Pure, with the spec handed in — this is the fenced side, and the registry
 * lookup belongs to the caller.
 */
export const normaliseParamCommand = (
  command: Extract<Command, { op: "setParam" }>,
  spec: ParamSpec | undefined,
  design: Design,
): Command | null => {
  // No spec means a stale key or an unknown component, and text has no default
  // to compare against — free text is not "set to the default", it is written.
  // Both record what was asked for.
  if (spec === undefined || spec.kind === "text") return command;
  if (command.value !== spec.default) return command;

  const node = design.nodes.find((each) => each.id === command.nodeId);
  const wasPresent = node?.params !== undefined && command.key in node.params;

  return wasPresent ? { op: "unsetParam", nodeId: command.nodeId, key: command.key } : null;
};
