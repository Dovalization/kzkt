import type { Design, SUGGESTED_GROUP_TAGS } from "kzkt/design/design";

/** One of the suggested group tags. A tag a user types freely is not a kind and draws nothing. */
export type GroupKind = (typeof SUGGESTED_GROUP_TAGS)[number];

export type GroupOutline = "solid" | "dashed" | "double";

/** A glyph name. The renderer maps each one to a drawing, and fails to compile without one. */
export type GroupGlyph = "shield" | "server";

/**
 * How each kind looks, and the only place that says so. A tag added to `SUGGESTED_GROUP_TAGS`
 * fails to compile until it has a row here.
 */
export const GROUP_KIND_LOOK: Record<
  GroupKind,
  { outline: GroupOutline; glyph: GroupGlyph | undefined }
> = {
  "trust-zone": { outline: "dashed", glyph: "shield" },
  deployment: { outline: "double", glyph: "server" },
  logical: { outline: "solid", glyph: undefined },
};

/** Strongest first. The outline is the first kind's, and the glyphs follow in this order. */
export const GROUP_KINDS_IN_PRECEDENCE: readonly GroupKind[] = [
  "trust-zone",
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
