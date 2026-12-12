import type { Design } from "./design";

/**
 * One canonical form for a design, so "are these two the same?" has one answer.
 * There is no digest over it — invariant 11 records why the hash went and the
 * form stayed. `solveKey` answers the other question, *have I computed this
 * already*.
 */

/** An element that carries its own stable ordering key. */
const hasId = (value: unknown): value is { id: string } =>
  typeof value === "object" &&
  value !== null &&
  "id" in value &&
  typeof (value as { id: unknown }).id === "string";

/**
 * Recursively sorts object keys, and sorts arrays whose elements ALL carry a
 * string `id`, so two structurally equal designs serialise identically. Arrays
 * of plain strings — `childIds`, `tags` — keep their order, since nothing there
 * has a key to sort on and the order may mean something.
 *
 * Nothing in the codebase currently produces a reorder for the array sort to
 * absorb; it stays because order is not semantic, so the next thing that
 * reorders one should cost a cache miss rather than a wrong answer about
 * whether anything changed.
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
    // `-0` and `0` are the same number but serialise differently, and JSON
    // cannot spell NaN or Infinity — a form that silently differs is worse
    // than one that refuses.
    if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        throw new Error(`Cannot canonicalise a non-finite number: ${String(value)}`);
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
 * Any value in canonical form, as a string that can be compared. Exported so
 * that "these two are different" means one thing to both the diff and the solve
 * cache: two notions of equality would let a diff report no change to a design
 * the cache had treated as new.
 */
export const toCanonicalJson = (value: unknown): string => JSON.stringify(canonicalise(value));

/**
 * A design's semantic content as one comparable string, `layout` and `routes`
 * excluded —
 * invariant 5's boundary made concrete, and why the solve cache hits across a
 * drag and the diff panel reports nothing for one.
 */
export function toCanonicalDesignForm(design: Design): string {
  const semantic = Object.fromEntries(
    Object.entries(design).filter(([key]) => key !== "layout" && key !== "routes"),
  );
  return JSON.stringify(canonicalise(semantic));
}
