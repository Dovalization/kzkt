import { applyCommand } from "@/design/commands";

import type { Design } from "@/design/design";
import type { Command } from "@/design/history";

/**
 * Going back to a point in the log, as one ordinary command
 * (`docs/MILESTONE-16.md`).
 *
 * **No new mechanism.** A revert is the inverse of everything since the target,
 * which is exactly what `batch` already means — and `applyCommand` already
 * knows how to invert one, members inverted and in reverse order, with tests
 * pinning the order that is easy to get wrong. So this builds the forward batch
 * that got the document here and asks for its inverse, rather than composing
 * inverses by hand and getting the same rule slightly different.
 *
 * The forward batch is never dispatched. It exists only as the argument.
 *
 * That the result is an ordinary `Command` is the whole point: it dispatches,
 * lands in the log as its own authored entry, relays in Phase 17 like anything
 * else, and is itself revertible. No state restore, no special path.
 */
export function revertCommand(
  designAtTarget: Design,
  since: Command[],
  label: string,
): Command | null {
  // Nothing after the target means the document is already there. `null` rather
  // than an empty batch, which would append an entry recording that nothing
  // happened.
  if (since.length === 0) return null;

  const forward: Command = { op: "batch", label, commands: since };
  return applyCommand(designAtTarget, forward).inverse;
}
