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

  // A collaborator row carries the person's own name; the owner's is on the
  // design. Whoever is connecting is one or the other.
  const asCollaborator = access.collaborators.find((each) => each.userId === userId);

  return {
    // Per socket, not per person: one person with two tabs is two cursors, and
    // collapsing them is the roster's job rather than this one's.
    connectionId: crypto.randomUUID(),
    userId,
    name: asCollaborator?.name ?? access.owner.name ?? null,
    image: asCollaborator?.image ?? access.owner.image ?? null,
    role,
  };
}
