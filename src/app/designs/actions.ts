"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { createSeedScene } from "@/engine/new-scene";
import { Scene } from "@/engine/schema";
import * as designs from "@/lib/designs";
import { isAuthConfigured } from "@/lib/env";
import { fail, notFound, type Result, succeed, unauthorized } from "@/lib/result";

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

  const created = await designs.saveDesign({ userId, scene: createSeedScene() });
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
 * `Scene` at a trust boundary asserts exactly what has not been checked.
 */
export async function saveScene(id: string, scene: unknown): Promise<Result<{ hash: string }>> {
  const userId = await requireUserId();
  if (!userId) return unauthorized();

  const parsed = Scene.safeParse(scene);
  if (!parsed.success) return fail("That does not look like a scene.", 400);

  // Read first, so saving a scene cannot silently wipe a workload: `saveDesign`
  // treats an absent `workload` the same as an explicit null.
  const existing = await designs.getDesign(userId, id);
  if (existing === null) return notFound();

  const saved = await designs.saveDesign({
    userId,
    id,
    scene: parsed.data,
    workload: existing.workload,
  });
  if (saved === null) return notFound();

  revalidatePath("/designs");
  return succeed({ hash: saved.contentHash });
}

export async function renameDesign(id: string, title: string): Promise<Result<null>> {
  const userId = await requireUserId();
  if (!userId) return unauthorized();

  const trimmed = title.trim();
  if (trimmed.length === 0) return fail("A design needs a title.", 400);

  const existing = await designs.getDesign(userId, id);
  if (existing === null) return notFound();

  // The title lives in the scene; the column is a projection of it. Writing
  // through the scene is what keeps that true.
  const saved = await designs.saveDesign({
    userId,
    id,
    scene: { ...existing.scene, title: trimmed },
    workload: existing.workload,
  });
  if (saved === null) return notFound();

  revalidatePath("/designs");
  return succeed(null);
}

export async function removeDesign(id: string): Promise<Result<null>> {
  const userId = await requireUserId();
  if (!userId) return unauthorized();

  const deleted = await designs.deleteDesign(userId, id);
  if (!deleted) return notFound();

  revalidatePath("/designs");
  return succeed(null);
}
