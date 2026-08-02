"use server";

import { revalidatePath } from "next/cache";

import { z } from "zod";

import { auth } from "@/auth";
import { createSeedScene } from "@/engine/new-scene";
import { Scene, WorkloadSpec } from "@/engine/schema";
import { createDefaultWorkload } from "@/engine/workload";
import * as designs from "@/lib/designs";
import { isAuthConfigured } from "@/lib/env";
import { fail, notFound, type Result, succeed, unauthorized } from "@/lib/result";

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
  // Same guard as `page.tsx`: a Server Action is a public endpoint, reachable
  // whatever the UI shows, and `auth()` throws rather than returning nothing
  // when no OAuth app is configured.
  if (!isAuthConfigured) return null;

  const session = await auth();
  return session?.user?.id ?? null;
}

export async function createDesign(): Promise<Result<{ id: string }>> {
  const userId = await requireUserId();
  if (!userId) return unauthorized();

  // Created with a workload rather than leaving the column null and letting the
  // canvas synthesise the same one on open. Both give a design one class at the
  // seed node; only one of them is a complete row.
  const scene = createSeedScene(() => crypto.randomUUID());
  const created = await designs.saveDesign({
    userId,
    scene,
    workload: createDefaultWorkload(scene.nodes[0]?.id ?? ""),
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
 * `scene` is `unknown` because it arrives from a client, and typing a parameter
 * `Scene` at a trust boundary asserts exactly what has not been checked. `id`
 * is `unknown` for the same reason — a TypeScript annotation is not a check.
 */
export async function saveScene(
  id: unknown,
  scene: unknown,
  workload: unknown,
): Promise<Result<{ hash: string }>> {
  const userId = await requireUserId();
  if (!userId) return unauthorized();

  const parsedId = DesignId.safeParse(id);
  if (!parsedId.success) return fail("That does not look like a design id.", 400);

  const parsed = Scene.safeParse(scene);
  if (!parsed.success) return fail("That does not look like a scene.", 400);

  const parsedWorkload = WorkloadSpec.safeParse(workload);
  if (!parsedWorkload.success) return fail("That does not look like a workload.", 400);

  // Still read first. The workload now arrives with the scene, so this is no
  // longer what keeps it from being wiped — it is the ownership check, and
  // `saveDesign` returning null on a foreign row is the one that enforces it.
  const existing = await designs.getDesign(userId, parsedId.data);
  if (existing === null) return notFound();

  const saved = await designs.saveDesign({
    userId,
    id: parsedId.data,
    scene: parsed.data,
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
