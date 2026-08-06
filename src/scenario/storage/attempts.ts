import { get, set } from "idb-keyval";
import { z } from "zod";

import { Attempt } from "@/scenario/attempt";

/**
 * Attempt persistence.
 *
 * Local like the autosave beside it, on the same reasoning: a scenario is
 * reachable signed out, so finishing one has to be too. No account, no network,
 * no cloud fallback — invariant 12.
 *
 * Takes a slot string and does not know what a scenario is, which is the split
 * `autosaveSlot` already made when it moved to `app/scenes.ts`: infrastructure
 * should not know the app's screens. What an attempt MEANS is `engine/attempt.ts`;
 * which key it lives under is `app/scenes.ts`; this file is the bytes.
 */

/**
 * Where a scenario's submitted attempts live.
 *
 * Here rather than beside `autosaveSlot`, which the two only looked alike
 * enough to share. `autosaveSlot` switches on which SCREEN you are on and so
 * belongs with the scenes; this takes an id and answers a question about
 * storage, which is this file. They are also kept apart because the
 * work in progress is overwritten every few seconds; an attempt is never
 * overwritten at all. One key holding both would make every debounced save a
 * rewrite of the whole history.
 */
export function attemptsSlot(scenarioId: string): string {
  return `sdc:attempts:${scenarioId}`;
}

/** A list, so one bad record cannot make the shape unreadable. */
const StoredAttempts = z.array(z.unknown());

/**
 * The attempts in this slot, oldest first.
 *
 * Parsed on the way out because storage guarantees nothing — an older schema, a
 * half-written record, a design naming a component the registry has dropped.
 *
 * Per record rather than all-or-nothing, which is the opposite of what
 * `restoreDocument` does and deliberately so: that function is loading the work
 * you have open, where dropping one silently would lose what you were doing.
 * This is a list of past attempts, and refusing all five because the first no
 * longer parses would throw away four that still do.
 *
 * The drops are counted and warned about rather than swallowed. Losing history
 * quietly is how you find out much later that it was never being kept.
 */
export async function loadAttempts(slot: string): Promise<Attempt[]> {
  const stored = await get(slot);
  if (stored === undefined) return [];

  const list = StoredAttempts.safeParse(stored);
  if (!list.success) {
    console.warn(`Ignored the attempts in \`${slot}\` — not a list.`);
    return [];
  }

  const parsed = list.data.map((record) => Attempt.safeParse(record));
  const dropped = parsed.filter((attempt) => !attempt.success).length;
  if (dropped > 0) {
    console.warn(
      `Dropped ${dropped.toString()} unreadable attempt(s) from \`${slot}\` — they no longer match the schema.`,
    );
  }

  return parsed.flatMap((attempt) => (attempt.success ? [attempt.data] : []));
}

/**
 * Append an attempt and hand back the list it joined.
 *
 * Read-modify-write, which is safe here for a reason worth stating rather than
 * assuming: submitting is a click, one tab owns the slot, and nothing else
 * writes this key. It would not be safe for the autosave slot, which is written
 * on a timer.
 *
 * Unbounded, and that is a decision rather than an oversight. An attempt is a
 * design and a design is small, submitting is deliberate, and a cap would need
 * a rule for which end to drop — the first attempt is the one worth comparing
 * against, so "keep the last N" throws away the most interesting record.
 * Revisit if a slot ever actually grows.
 */
export async function recordAttempt(slot: string, attempt: Attempt): Promise<Attempt[]> {
  const attempts = [...(await loadAttempts(slot)), attempt];
  await set(slot, attempts);
  return attempts;
}
