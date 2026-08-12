import "server-only";

import { getDesignAccess } from "@/design/storage/designs";
import { designRoleFor } from "@/design/storage/permissions";

import type { Participant } from "@/realtime/message";

/**
 * Who is connecting, and at what role — or `null` for somebody with no business
 * in this room.
 *
 * Shared by both adapters so the answer cannot differ between them. That
 * matters more than the four lines it saves: a local dev server that computed a
 * role slightly differently would let you test a permission model nobody
 * deploys, which is worse than not testing it at all.
 *
 * `designRoleFor` is the same function `[id]/page.tsx` uses to decide whether to
 * render a read-only board. One rule, three callers.
 */
export async function participantFor(
  designId: string,
  userId: string,
): Promise<Participant | null> {
  const access = await getDesignAccess(designId);
  const role = access && designRoleFor(userId, access, access.collaborators);
  if (!access || !role) return null;

  /*
   * Whose identity to use — chosen, not fallen back to.
   *
   * This was `asCollaborator?.image ?? access.owner.image`, which reads as a
   * fallback and is not one: a collaborator with no avatar of their own has a
   * null `image`, so the `??` reached past them and dressed them in the OWNER's
   * face. Found with two real sessions — Bob Mercer, who has no avatar, was
   * wearing the owner's photo in the roster on both screens.
   *
   * A public-link editor is neither, so their name stays null and the roster
   * falls back to `initialsFrom`'s `"?"` — present, and honestly unnamed.
   */
  const identity =
    access.collaborators.find((each) => each.userId === userId) ??
    (role === "owner" ? access.owner : null);

  return {
    // Per socket, not per person: one person with two tabs is two cursors, and
    // collapsing them is the roster's job rather than this one's.
    connectionId: crypto.randomUUID(),
    userId,
    name: identity?.name ?? null,
    image: identity?.image ?? null,
    role,
  };
}
