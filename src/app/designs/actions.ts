"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { z } from "zod";

import { Design } from "@/design/design";
import { Command } from "@/design/history";
import { createSeedDesign } from "@/design/new-design";
import * as designs from "@/design/storage/designs";
import * as history from "@/design/storage/history";
import { designRoleFor } from "@/design/storage/permissions";
import { findUserByEmail } from "@/shared/infra/accounts";
import { currentUser } from "@/shared/infra/auth";
import { sendCollaboratorInviteEmail } from "@/shared/infra/email";
import { fail, notFound, type Result, succeed, unauthorized } from "@/shared/utils/result";
import { WorkloadSpec } from "@/simulation/workload";
import { createDefaultWorkload } from "@/simulation/workload";

import type { PersistedRow } from "@/design/store";

/** Design ids are cuids minted by Prisma — never trust the client's claim. */
const DesignId = z.string().min(1);
const CollaboratorRole = z.enum(["viewer", "editor"]);
const Visibility = z.enum(["private", "restricted", "public"]);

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

  const parsedWorkload = WorkloadSpec.safeParse(workload);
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

  const parsedWorkload = WorkloadSpec.safeParse(workload);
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

  const parsedWorkload = WorkloadSpec.safeParse(workload);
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
 * Gated by having any role at all — a viewer reads the record, because "what
 * happened to this document" is not the new disclosure. **Who** did it is, and
 * `withAuthors` is what withholds it below `editor`: the names are dropped in
 * the query, so a viewer's payload does not contain them and no UI mistake can
 * leak them. `docs/MILESTONE-16.md` step 0.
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

  const access = await designs.getDesignAccess(parsedId.data);
  const role = access && designRoleFor(userId, access, access.collaborators);
  if (!role) return notFound();

  return succeed(
    await history.listHistory(parsedId.data, role !== "viewer", {
      ...(parsedBefore.data === undefined ? {} : { before: parsedBefore.data }),
    }),
  );
}

/**
 * The command that takes a design back to a point in its log, for the caller
 * to dispatch.
 *
 * **Owner-only**, gated the way `deleteDesign` is rather than through
 * `writableBy` — the same reasoning Phase 14 recorded for delete: an editor
 * changing a field is recoverable, and rolling the whole document back over
 * other people's work is a different kind of act. The action refuses it; the
 * UI merely also hides it.
 *
 * **Computed here rather than in the browser** because a client holds only a
 * window of the log (`docs/MILESTONE-16.md`) and cannot build inverses for
 * entries outside it. What comes back is an ordinary `Command`: dispatching it
 * puts the revert in the log as its own authored entry, which is itself
 * revertible. Nothing here writes — the client's normal save path does that,
 * which is what keeps revert off a second write path.
 */
export async function revertCommandFor(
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

/**
 * Access plus role, or `null` for anything that should read as `notFound()`
 * to the caller — no row, or a role of neither `"owner"` nor `"editor"`.
 * Shared by the three sharing-management actions below, all gated the same
 * way per the plan this shipped from.
 */
async function requireEditorAccess(
  callerId: string,
  designId: string,
): Promise<designs.DesignAccess | null> {
  const access = await designs.getDesignAccess(designId);
  if (access === null) return null;

  const role = designRoleFor(callerId, access, access.collaborators);
  return role === "owner" || role === "editor" ? access : null;
}

/** The scheme + host of the request that invoked this action. */
async function requestOrigin(): Promise<string> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("host") ?? "localhost:3000";
  const protocol = host.startsWith("localhost") ? "http" : "https";
  return `${protocol}://${host}`;
}

/**
 * Invites an account to a design by email — v1 only ever resolves to an
 * *existing* `User` row (`docs`/the plan this shipped from flag the
 * pending-invite case as deliberately out of scope). Re-inviting an already
 * -invited address updates their role rather than erroring.
 */
export async function inviteCollaborator(
  designId: unknown,
  email: unknown,
  role: unknown,
): Promise<Result<{ userId: string; name: string | null; image: string | null }>> {
  const inviter = await currentUser();
  if (!inviter?.id) return unauthorized();

  const parsedId = DesignId.safeParse(designId);
  if (!parsedId.success) return fail("That does not look like a design id.", 400);
  const parsedEmail = z.string().email().safeParse(email);
  if (!parsedEmail.success) return fail("That does not look like an email address.", 400);
  const parsedRole = CollaboratorRole.safeParse(role);
  if (!parsedRole.success) return fail("That does not look like a role.", 400);

  const access = await requireEditorAccess(inviter.id, parsedId.data);
  if (access === null) return notFound();

  if (parsedEmail.data === inviter.email) return fail("You already have access.", 400);

  const invitedUser = await findUserByEmail(parsedEmail.data);
  if (invitedUser === null) {
    return fail("No account with that email exists yet.", 404);
  }
  if (invitedUser.id === access.userId) return fail("They already own this design.", 400);

  const invited = await designs.addCollaborator(
    inviter.id,
    parsedId.data,
    invitedUser.id,
    parsedRole.data,
  );
  if (!invited) return notFound();

  const origin = await requestOrigin();
  await sendCollaboratorInviteEmail({
    to: parsedEmail.data,
    designTitle: access.title,
    designUrl: `${origin}/designs/${parsedId.data}`,
    invitedByName: inviter.name ?? inviter.email ?? "Someone",
    role: parsedRole.data,
  });

  revalidatePath(`/designs/${parsedId.data}`);
  return succeed({ userId: invitedUser.id, name: invitedUser.name, image: invitedUser.image });
}

/**
 * Changes an existing collaborator's role.
 *
 * Separate from `inviteCollaborator` even though both end at the same upsert,
 * because inviting *notifies* and this must not: being moved from viewer to
 * editor is not a second "someone shared a design with you" email. It also
 * takes a `userId` rather than an address — the caller is acting on a row it
 * can already see, so there is nothing to look up and no way to probe which
 * emails have accounts.
 */
export async function setCollaboratorRole(
  designId: unknown,
  collaboratorUserId: unknown,
  role: unknown,
): Promise<Result<null>> {
  const callerId = await requireUserId();
  if (!callerId) return unauthorized();

  const parsedId = DesignId.safeParse(designId);
  if (!parsedId.success) return fail("That does not look like a design id.", 400);
  const parsedCollaboratorId = z.string().min(1).safeParse(collaboratorUserId);
  if (!parsedCollaboratorId.success) return fail("That does not look like a user id.", 400);
  const parsedRole = CollaboratorRole.safeParse(role);
  if (!parsedRole.success) return fail("That does not look like a role.", 400);

  const access = await requireEditorAccess(callerId, parsedId.data);
  if (access === null) return notFound();

  // The owner holds their role by owning the row, not through a
  // `DesignCollaborator`. Upserting one would hand them a second, weaker
  // grant and put a removable "Owner" in the list.
  if (parsedCollaboratorId.data === access.userId) {
    return fail("The owner's role cannot be changed.", 400);
  }

  const updated = await designs.addCollaborator(
    callerId,
    parsedId.data,
    parsedCollaboratorId.data,
    parsedRole.data,
  );
  if (!updated) return notFound();

  revalidatePath(`/designs/${parsedId.data}`);
  return succeed(null);
}

export async function removeCollaborator(
  designId: unknown,
  collaboratorUserId: unknown,
): Promise<Result<null>> {
  const callerId = await requireUserId();
  if (!callerId) return unauthorized();

  const parsedId = DesignId.safeParse(designId);
  if (!parsedId.success) return fail("That does not look like a design id.", 400);
  const parsedCollaboratorId = z.string().min(1).safeParse(collaboratorUserId);
  if (!parsedCollaboratorId.success) return fail("That does not look like a user id.", 400);

  const access = await requireEditorAccess(callerId, parsedId.data);
  if (access === null) return notFound();

  const removed = await designs.removeCollaborator(
    callerId,
    parsedId.data,
    parsedCollaboratorId.data,
  );
  if (!removed) return notFound();

  revalidatePath(`/designs/${parsedId.data}`);
  return succeed(null);
}

export async function setDesignVisibility(
  designId: unknown,
  visibility: unknown,
  publicRole?: unknown,
): Promise<Result<null>> {
  const callerId = await requireUserId();
  if (!callerId) return unauthorized();

  const parsedId = DesignId.safeParse(designId);
  if (!parsedId.success) return fail("That does not look like a design id.", 400);
  const parsedVisibility = Visibility.safeParse(visibility);
  if (!parsedVisibility.success) return fail("That does not look like a visibility setting.", 400);

  // `publicRole` is only meaningful alongside `"public"` — resolved to `null`
  // for every other visibility regardless of what was passed, rather than
  // trusting the caller to keep the two consistent (`prisma/schema.prisma`'s
  // own doc comment on `DesignVisibility`).
  const parsedPublicRole =
    parsedVisibility.data === "public" ? CollaboratorRole.safeParse(publicRole) : undefined;
  if (parsedPublicRole !== undefined && !parsedPublicRole.success) {
    return fail("A public link needs a role — viewer or editor.", 400);
  }
  const resolvedPublicRole = parsedPublicRole?.success ? parsedPublicRole.data : null;

  const access = await requireEditorAccess(callerId, parsedId.data);
  if (access === null) return notFound();

  const updated = await designs.setVisibility(
    callerId,
    parsedId.data,
    parsedVisibility.data,
    resolvedPublicRole,
  );
  if (!updated) return notFound();

  revalidatePath(`/designs/${parsedId.data}`);
  return succeed(null);
}
