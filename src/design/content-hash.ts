import type { Design } from "@/design/design";

/**
 * One canonical form for a design, so "are these two the same?" has one answer.
 *
 * **There used to be a SHA-256 over this, stored as `Design.content_hash` and
 * shown as a six-character badge in the design list. It is gone.** Auditing it
 * during Phase 15 found the badge was its only consumer: the value `saveDesign`
 * returned was never read, and `ShareBundle.contentHash` was declared and never
 * verified. Meanwhile the two things that genuinely depend on this file — the
 * diff's `differs`, and the solve cache key — want the canonical FORM and never
 * wanted a digest of it. `updatedAt` covers what the badge was showing, since
 * autosave only writes when the document actually changed.
 *
 * That reverses invariant 11 and a locked decision; `CLAUDE.md` records both.
 *
 * `docs/SCHEMA.md` covers what canonicalisation buys and why the workload is
 * excluded; `solveKey` answers the other question, *have I computed this
 * already*.
 */

/** An element that carries its own stable ordering key. */
const hasId = (value: unknown): value is { id: string } =>
  typeof value === "object" &&
  value !== null &&
  "id" in value &&
  typeof (value as { id: unknown }).id === "string";

/**
 * Recursively sorts object keys so two structurally equal designs serialise
 * identically regardless of the order their properties were built in — and
 * sorts arrays of id-bearing elements for the same reason.
 *
 * **Arrays used to keep their order.** The original note said element order in
 * `nodes` and `edges` "is not semantically meaningful today, but sorting them
 * would require a stable ordering key, and inventing one here would quietly
 * become part of the format." The first half is right and the second never
 * held: `nodes`, `edges` and `groups` all already carry `id`.
 *
 * It was added under Phase 15 because the inverse of `removeNode` re-added by
 * appending, so a deleted-then-restored node landed at the end of its array.
 * That is fixed at the source now — the add-shaped commands carry an `index`
 * and an inverse restores position exactly — so **nothing in this codebase
 * currently produces a reorder for this to absorb.** It stays as the belt to
 * that braces: order is not semantic, two designs that differ only in it are
 * the same design, and the next thing that reorders an array should cost a
 * solve-cache miss rather than a wrong answer about whether anything changed.
 *
 * No migration came with this, unlike what an earlier draft of this comment
 * assumed: nothing persists a canonical form. It is computed and compared in
 * memory, so changing it costs a cache miss and nothing else.
 *
 * Only arrays whose elements ALL carry a string `id` are sorted. `children`,
 * `tags` and every other array of plain strings keep their order, because
 * nothing there has a key to sort on and their order may well mean something.
 */
const canonicalise = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    const elements = value.map(canonicalise);
    if (!value.every(hasId)) return elements;

    return [...elements].sort((left, right) =>
      hasId(left) && hasId(right) ? left.id.localeCompare(right.id) : 0,
    );
  }

  if (value === null || typeof value !== "object") {
    // `-0` and `0` are the same number but serialise differently, and JSON has
    // no way to spell NaN or Infinity — none of which should ever reach here,
    // but a hash that silently differs is worse than one that refuses.
    if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        throw new Error(`Cannot hash a design containing a non-finite number: ${String(value)}`);
      }
      return value === 0 ? 0 : value;
    }
    return value;
  }

  return Object.keys(value as Record<string, unknown>)
    .sort()
    .reduce<Record<string, unknown>>((accumulator, key) => {
      accumulator[key] = canonicalise((value as Record<string, unknown>)[key]);
      return accumulator;
    }, {});
};

/**
 * Any value in canonical form, as a string that can be compared.
 *
 * Exported so that "these two are different" means one thing across the engine.
 * `design-diff` decides whether an edge changed and the solve cache decides
 * whether it has answered this design already; two notions of equality would
 * let a diff report no change to a design the cache had treated as new, which
 * is the one contradiction that makes a diff untrustworthy. `diffDesigns` is
 * tested against exactly that.
 */
export const canonicalJson = (value: unknown): string => JSON.stringify(canonicalise(value));

/**
 * A design's semantic content as one comparable string, `layout` excluded.
 *
 * The exclusion is invariant 5's boundary made concrete: moving a node changes
 * where it is drawn and nothing about what was designed, so two designs that
 * differ only in `layout` produce the same form here. That is why the solve
 * cache hits across a drag, and why the diff panel reports nothing for one.
 */
export function canonicalDesignForm(design: Design): string {
  const semantic = Object.fromEntries(Object.entries(design).filter(([key]) => key !== "layout"));
  return JSON.stringify(canonicalise(semantic));
}
