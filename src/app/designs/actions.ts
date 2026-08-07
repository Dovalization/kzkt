"use server";

import { revalidatePath } from "next/cache";

import { z } from "zod";

import { Design } from "@/design/design";
import { createSeedDesign } from "@/design/new-design";
import * as designs from "@/design/storage/designs";
import { currentUser } from "@/shared/infra/auth";
import { fail, notFound, type Result, succeed, unauthorized } from "@/shared/utils/result";
import { WorkloadSpec } from "@/simulation/workload";
import { createDefaultWorkload } from "@/simulation/workload";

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

export async function createDesign(): Promise<Result<{ id: string }>> {
  const userId = await requireUserId();
  if (!userId) return unauthorized();

  // Created with a workload rather than leaving the column null and letting the
  // canvas synthesise the same one on open. Both give a design one segment at
  // the seed node; only one of them is a complete row.
  const design = createSeedDesign(() => crypto.randomUUID());
  const created = await designs.saveDesign({
    userId,
    design,
    workload: createDefaultWorkload(design.nodes[0]?.id ?? ""),
  });
  if (created === null) return fail("Could not create the design.", 500);

  revalidatePath("/designs");
  return succeed({ id: created.id });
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

  const parsedWorkload = WorkloadSpec.safeParse(workload);
  if (!parsedWorkload.success) return fail("That does not look like a workload.", 400);

  const created = await designs.saveDesign({
    userId,
    design: parsedDesign.data,
    workload: parsedWorkload.data,
  });
  if (created === null) return fail("Could not create the design.", 500);

  revalidatePath("/designs");
  return succeed({ id: created.id });
}

/**
 * Explicit save, last write wins.
 *
 * No sync, no merge, no CRDT — two tabs editing one design is a race, and the
 * later save takes it. That is a real limitation and the right one for now:
 * merging graph edits is a project, and the local autosave already covers the
 * case this would mostly be protecting against.
 *
 * `design` is `unknown` because it arrives from a client, and typing a parameter
 * `Design` at a trust boundary asserts exactly what has not been checked. `id`
 * is `unknown` for the same reason — a TypeScript annotation is not a check.
 */
export async function saveDesign(
  id: unknown,
  design: unknown,
  workload: unknown,
): Promise<Result<{ hash: string }>> {
  const userId = await requireUserId();
  if (!userId) return unauthorized();

  const parsedId = DesignId.safeParse(id);
  if (!parsedId.success) return fail("That does not look like a design id.", 400);

  const parsed = Design.safeParse(design);
  if (!parsed.success) return fail("That does not look like a design.", 400);

  const parsedWorkload = WorkloadSpec.safeParse(workload);
  if (!parsedWorkload.success) return fail("That does not look like a workload.", 400);

  // Still read first. The workload now arrives with the design, so this is no
  // longer what keeps it from being wiped — it is the ownership check, and
  // `saveDesign` returning null on a foreign row is the one that enforces it.
  const existing = await designs.getDesign(userId, parsedId.data);
  if (existing === null) return notFound();

  const saved = await designs.saveDesign({
    userId,
    id: parsedId.data,
    design: parsed.data,
    workload: parsedWorkload.data,
  });
  if (saved === null) return notFound();

  revalidatePath("/designs");
  return succeed({ hash: saved.contentHash });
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
