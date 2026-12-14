import type { Design, SUGGESTED_GROUP_TAGS } from "kzkt/design/design";

/** One of the suggested group tags. A tag a user types freely is not a kind and draws nothing. */
export type GroupKind = (typeof SUGGESTED_GROUP_TAGS)[number];

/** What crossing the edge of the group means. */
export type GroupBoundary = "none" | "network" | "failure-domain";

export type GroupOutline = "solid" | "dashed" | "double";

/** A glyph name. The renderer maps each one to a drawing, and fails to compile without one. */
export type GroupGlyph = "shield" | "globe" | "server";

/**
 * What each kind is, and the only place that says so. A tag added to `SUGGESTED_GROUP_TAGS`
 * fails to compile until it has a row here. The glyph says which tag. The boundary says what
 * crossing the edge means, and the outline follows from it.
 */
export const GROUP_KIND_LOOK: Record<
  GroupKind,
  { boundary: GroupBoundary; glyph: GroupGlyph | undefined }
> = {
  "trust-zone": { boundary: "network", glyph: "shield" },
  external: { boundary: "network", glyph: "globe" },
  deployment: { boundary: "failure-domain", glyph: "server" },
  logical: { boundary: "none", glyph: undefined },
};

/** A new outline appears only with a new kind of boundary. */
export const GROUP_BOUNDARY_OUTLINE: Record<GroupBoundary, GroupOutline> = {
  none: "solid",
  network: "dashed",
  "failure-domain": "double",
};

/** Strongest first. A group with several boundaries takes the outline of the first. */
export const GROUP_BOUNDARIES_IN_PRECEDENCE: readonly GroupBoundary[] = [
  "network",
  "failure-domain",
  "none",
];

/** Strongest first. The glyphs follow in this order. */
export const GROUP_KINDS_IN_PRECEDENCE: readonly GroupKind[] = [
  "trust-zone",
  "external",
  "deployment",
  "logical",
];

/**
 * The kinds each group draws as, read from the group's own tags, in precedence order. A child of
 * a tagged group is not tagged by it. A group with no suggested tag is absent.
 */
export const getGroupKindsById = (
  design: Pick<Design, "groups">,
): ReadonlyMap<string, readonly GroupKind[]> =>
  new Map(
    (design.groups ?? []).flatMap((group) => {
      const kinds = GROUP_KINDS_IN_PRECEDENCE.filter((kind) => group.tags.includes(kind));
      return kinds.length > 0 ? [[group.id, kinds] as const] : [];
    }),
  );

export const getGroupOutline = (kinds: readonly GroupKind[] | undefined): GroupOutline => {
  const boundaries = (kinds ?? []).map((kind) => GROUP_KIND_LOOK[kind].boundary);
  const strongest = GROUP_BOUNDARIES_IN_PRECEDENCE.find((boundary) =>
    boundaries.includes(boundary),
  );
  return GROUP_BOUNDARY_OUTLINE[strongest ?? "none"];
};
