"use server";

import { revalidatePath } from "next/cache";

import { Design } from "kzkt/design/design";
import { Command } from "kzkt/design/history";
import { NewDesign, newDesignFrom } from "kzkt/design/new-design";
import { WorkloadInput } from "kzkt/simulation/workload";
import { z } from "zod";

import { currentUser } from "@/shared/infra/auth";
import { fail, notFound, type Result, succeed, unauthorized } from "@/shared/utils/result";
import * as designs from "@/storage/design/designs";
import * as history from "@/storage/design/history";

import type { PersistedRow } from "kzkt/design/store";

/** Design ids are cuids minted by Prisma — never trust the client's claim. */
const DesignId = z.string().min(1);

/**
 * Design mutations.
 *
 * The only thing these add over `lib/designs.ts` is the session: the repository
 * takes `userId` as an argument and knows nothing about who is asking, and this
 * layer is where "who is asking" is answered. Keeping that split means the
 * ownership rule is testable without a request.
 *
 * `session.user.id` comes from the JWT, not from a database read (see
 * `auth.ts`). Fine for an owner check — the id is stable for the life of the
 * account — and wrong for anything needing live user state.
 */
async function requireUserId(): Promise<string | null> {
  // A Server Action is a public endpoint, reachable whatever the UI shows, so
  // this runs on every one of them — `currentUser` carries the unconfigured
  // guard `auth()` needs and would otherwise be repeated here.
  const user = await currentUser();
  return user?.id ?? null;
}

export async function createDesign(input: unknown): Promise<Result<{ id: string }>> {
  const userId = await requireUserId();
  if (!userId) return unauthorized();

  // Re-parsed even though the dialog validates: a client is not a trust
  // boundary, and this action is reachable whatever the UI shows.
  const parsed = NewDesign.safeParse(input);
  if (!parsed.success) return fail("That does not look like a new design.", 400);

  const { design, workload } = newDesignFrom(parsed.data, () => crypto.randomUUID());
  const created = await designs.saveDesign({ userId, design, workload });
  if (designs.isSaveFailure(created)) return fail("Could not create the design.", 500);

  revalidatePath("/designs");
  return succeed({ id: created.record.id });
}

/**
 * A new design from a document the caller already built — `createDesign`'s
 * sibling for an entry point that starts from something other than a bare
 * seed. Kubernetes import is the first caller; nothing here is specific to
 * it, so a second importer needs no new action.
 *
 * `design`/`workload` are `unknown` for the same reason `saveDesign`'s are: a
 * client is not a trust boundary, and typing a parameter `Design` at one
 * asserts exactly what has not been checked yet. No `assertDesignIntegrity`
 * beyond the schema check — the same trust `createDesign`'s own seed and
 * `saveDesign`'s hand-edited documents already get, since every command that
 * can reach here goes through this same gate.
 */
export async function createDesignFrom(
  design: unknown,
  workload: unknown,
): Promise<Result<{ id: string }>> {
  const userId = await requireUserId();
  if (!userId) return unauthorized();

  const parsedDesign = Design.safeParse(design);
  if (!parsedDesign.success) return fail("That does not look like a design.", 400);

  const parsedWorkload = WorkloadInput.safeParse(workload);
  if (!parsedWorkload.success) return fail("That does not look like a workload.", 400);

  const created = await designs.saveDesign({
    userId,
    design: parsedDesign.data,
    workload: parsedWorkload.data,
  });
  if (designs.isSaveFailure(created)) return fail("Could not create the design.", 500);

  revalidatePath("/designs");
  return succeed({ id: created.record.id });
}

/**
 * The entries this save is also responsible for. Zod-parsed like everything
 * else crossing the boundary: `command` is the recursive `Command` union, which
 * is exactly the sort of thing a client should not be trusted to have got right.
 */
const NewHistoryEntries = z.array(
  z.object({
    command: Command,
    label: z.string(),
    undoesLogPosition: z.number().optional(),
  }),
);

/**
 * Explicit save.
 *
 * **Last write wins on the design, but not on the log.** Two tabs editing one
 * design is still a race and the later save still takes the `design` column —
 * no sync, no merge, no CRDT. What changed in Phase 16 is that a save carrying
 * history entries also carries the log tip it was computed against, and a
 * mismatch refuses the whole save instead of appending commands that were
 * computed against a design which has since moved. That is not a merge; it is
 * declining to write a log whose replay would not produce the stored design,
 * because a revert computed from it would land somewhere nobody asked for.
 *
 * `design` is `unknown` because it arrives from a client, and typing a parameter
 * `Design` at a trust boundary asserts exactly what has not been checked. `id`
 * is `unknown` for the same reason — a TypeScript annotation is not a check.
 */
export async function saveDesign(
  id: unknown,
  design: unknown,
  workload: unknown,
  historyEntries: unknown = [],
  expectedTip: unknown = undefined,
): Promise<Result<PersistedRow[]>> {
  const userId = await requireUserId();
  if (!userId) return unauthorized();

  const parsedId = DesignId.safeParse(id);
  if (!parsedId.success) return fail("That does not look like a design id.", 400);

  const parsed = Design.safeParse(design);
  if (!parsed.success) return fail("That does not look like a design.", 400);

  const parsedWorkload = WorkloadInput.safeParse(workload);
  if (!parsedWorkload.success) return fail("That does not look like a workload.", 400);

  const parsedHistory = NewHistoryEntries.safeParse(historyEntries);
  if (!parsedHistory.success) return fail("That does not look like a history.", 400);

  const parsedTip = z.number().optional().safeParse(expectedTip);
  if (!parsedTip.success) return fail("That does not look like a log position.", 400);

  // Still read first. The workload now arrives with the design, so this is no
  // longer what keeps it from being wiped — it is the ownership check, and
  // `saveDesign` refusing a foreign row is the one that enforces it.
  const existing = await designs.getDesign(userId, parsedId.data);
  if (existing === null) return notFound();

  const saved = await designs.saveDesign({
    userId,
    id: parsedId.data,
    design: parsed.data,
    workload: parsedWorkload.data,
    history: parsedHistory.data,
    ...(parsedTip.data === undefined ? {} : { expectedTip: parsedTip.data }),
  });

  if (saved === "stale") {
    return fail("This design changed somewhere else. Reload to pick up the newer version.", 409);
  }
  if (designs.isSaveFailure(saved)) return notFound();

  revalidatePath("/designs");
  // The positions and timestamps the log assigned, for the caller to relay —
  // `createdAt` is Postgres's, so a peer files the edit at the time a reload
  // would show rather than at the sender's clock.
  return succeed(saved.persisted);
}

/**
 * The traffic model alone — what a change to it costs, now that it no longer
 * drags the whole document along with it.
 *
 * Separate from `saveDesign` rather than a flag on it: the workload has no
 * command and so nothing pending, so a flush carrying only a workload would
 * otherwise take the no-history path and write the `design` column too. See
 * `designs.saveWorkload`.
 */
export async function saveWorkload(id: unknown, workload: unknown): Promise<Result<null>> {
  const userId = await requireUserId();
  if (!userId) return unauthorized();

  const parsedId = DesignId.safeParse(id);
  if (!parsedId.success) return fail("That does not look like a design id.", 400);

  const parsedWorkload = WorkloadInput.safeParse(workload);
  if (!parsedWorkload.success) return fail("That does not look like a workload.", 400);

  const saved = await designs.saveWorkload(userId, parsedId.data, parsedWorkload.data);
  if (!saved) return notFound();

  revalidatePath("/designs");
  return succeed(null);
}

export async function removeDesign(id: unknown): Promise<Result<null>> {
  const userId = await requireUserId();
  if (!userId) return unauthorized();

  const parsedId = DesignId.safeParse(id);
  if (!parsedId.success) return fail("That does not look like a design id.", 400);

  const deleted = await designs.deleteDesign(userId, parsedId.data);
  if (!deleted) return notFound();

  revalidatePath("/designs");
  return succeed(null);
}

/**
 * A page of a design's history, newest first, for the panel that reads it.
 *
 * Gated on owning the design, which since Phase 27 is the only way to read one
 * at all. It used to be gated on holding any role, with the authors withheld
 * below `editor` — `docs/MILESTONE-27.md` has why neither half survived.
 */
export async function designHistoryPage(
  designId: unknown,
  before: unknown = undefined,
): Promise<Result<history.HistoryEntryRecord[]>> {
  const userId = await requireUserId();
  if (!userId) return unauthorized();

  const parsedId = DesignId.safeParse(designId);
  if (!parsedId.success) return fail("That does not look like a design id.", 400);

  const parsedBefore = z.number().optional().safeParse(before);
  if (!parsedBefore.success) return fail("That does not look like a log position.", 400);

  const owned = await designs.getDesign(userId, parsedId.data);
  if (owned === null) return notFound();

  return succeed(
    await history.listHistory(parsedId.data, {
      ...(parsedBefore.data === undefined ? {} : { before: parsedBefore.data }),
    }),
  );
}

/**
 * The command that takes a design back to a point in its log, for the caller
 * to dispatch.
 *
 * **Owner-only**, which since Phase 27 is what every read and write here is.
 * It was owner-only before that too, and deliberately narrower than the rest:
 * an editor changing a field is recoverable, and rolling the whole document
 * back over other people's work is a different kind of act.
 *
 * **Computed here rather than in the browser** because a client holds only a
 * window of the log (`docs/MILESTONE-16.md`) and cannot build inverses for
 * entries outside it. What comes back is an ordinary `Command`: dispatching it
 * puts the revert in the log as its own authored entry, which is itself
 * revertible. Nothing here writes — the client's normal save path does that,
 * which is what keeps revert off a second write path.
 */
export async function toRevertCommand(
  designId: unknown,
  toLogPosition: unknown,
): Promise<Result<history.RevertPlan>> {
  const userId = await requireUserId();
  if (!userId) return unauthorized();

  const parsedId = DesignId.safeParse(designId);
  if (!parsedId.success) return fail("That does not look like a design id.", 400);

  const parsedPosition = z.number().int().nonnegative().safeParse(toLogPosition);
  if (!parsedPosition.success) return fail("That does not look like a log position.", 400);

  const plan = await history.revertPlan(userId, parsedId.data, parsedPosition.data);

  if (plan === "not-owner") {
    // Deliberately not `notFound()`, unlike the rest of this file. The
    // 404-never-403 rule exists so an id cannot be probed for existence — and
    // an editor asking this already has the design open, so hiding it behind
    // "no such design" would be a lie they can disprove by looking at the page
    // they are on. What is being refused here is the ACTION, not the row.
    return fail("Only the owner can revert this design.", 403);
  }
  if (plan === "already-there") return fail("This design is already at that point.", 400);

  return succeed(plan);
}
