import type { CollaboratorRole, DesignVisibility } from "@prisma/client";

export type DesignRole = "owner" | "editor" | "viewer";

export interface DesignAccessRecord {
  userId: string;
  visibility: DesignVisibility;
  publicRole: CollaboratorRole | null;
}

export interface CollaboratorGrant {
  userId: string;
  role: CollaboratorRole;
}

/**
 * The caller's ceiling on a design, or `null` for no access at all. Returns one
 * role rather than two booleans because `"editor"` is a strict superset of
 * `"viewer"` everywhere this is consumed (`prisma/schema.prisma`).
 *
 * Pure and DB-free on purpose: every branch is a unit test.
 */
export function designRoleFor(
  userId: string | null,
  design: DesignAccessRecord,
  collaborators: CollaboratorGrant[],
): DesignRole | null {
  if (userId !== null && userId === design.userId) return "owner";

  const grant =
    userId === null ? undefined : collaborators.find((candidate) => candidate.userId === userId);
  if (grant !== undefined) return grant.role;

  // Checking `publicRole` alone would be enough, since it is only ever set
  // alongside `visibility: "public"` — spelled out rather than trusting a
  // column the schema itself calls meaningless otherwise.
  if (design.visibility === "public" && design.publicRole !== null) return design.publicRole;

  return null;
}
