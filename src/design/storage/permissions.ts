import type { CollaboratorRole, DesignVisibility } from "@prisma/client";

/**
 * Who besides the owner can reach a design, computed from the same three
 * ingredients every access check below needs: the design's own
 * owner/visibility/publicRole, and the caller's row (if any) in
 * `DesignCollaborator`. Pure and DB-free on purpose — every branch is a unit
 * test, not an integration test.
 *
 * `"editor"` is treated as a strict superset of `"viewer"` everywhere this is
 * consumed (`prisma/schema.prisma`'s own doc comment on `CollaboratorRole`),
 * so this returns the caller's ceiling rather than two separate booleans.
 */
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

export function designRoleFor(
  userId: string | null,
  design: DesignAccessRecord,
  collaborators: CollaboratorGrant[],
): DesignRole | null {
  if (userId !== null && userId === design.userId) return "owner";

  const grant = userId === null ? undefined : collaborators.find((c) => c.userId === userId);
  if (grant !== undefined) return grant.role;

  // `publicRole` is only ever set alongside `visibility: "public"` — checking
  // it alone would be enough, but the schema's own doc comment on
  // `DesignVisibility` calls it "meaningless otherwise", so this makes the
  // dependency explicit rather than trusting a column that isn't the source
  // of truth for it.
  if (design.visibility === "public" && design.publicRole !== null) return design.publicRole;

  return null;
}
