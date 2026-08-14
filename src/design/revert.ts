import { applyCommand } from "@/design/commands";

import type { Design } from "@/design/design";
import type { Command } from "@/design/history";

/**
 * Going back to a point in the log, as one ordinary command.
 *
 * **No new mechanism.** A revert is the inverse of everything since the target,
 * which is what `batch` already means — so this builds the forward batch that
 * got the document here and asks `applyCommand` for its inverse, rather than
 * composing inverses by hand and getting the same rule slightly different. The
 * forward batch is never dispatched; it exists only as the argument.
 *
 * The result being an ordinary `Command` is the point: it dispatches, lands in
 * the log as its own authored entry, relays, and is itself revertible.
 */
export function revertCommand(
  designAtTarget: Design,
  since: Command[],
  label: string,
): Command | null {
  // `null` rather than an empty batch, which would append an entry recording
  // that nothing happened.
  if (since.length === 0) return null;

  const forward: Command = { op: "batch", label, commands: since };
  return applyCommand(designAtTarget, forward).inverse;
}
