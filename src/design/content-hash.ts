import type { Design } from "@/design/design";

/**
 * A content hash over the canonical semantic form of a design — the answer to
 * *which design is this*. `docs/SCHEMA.md` covers what the canonicalisation
 * buys and why the workload is excluded; `solveKey` answers the other question,
 * *have I computed this already*.
 *
 * Three things a maintainer of this file has to know:
 *
 *   - **Changing it invalidates every stored hash.** Treat it as a format
 *     decision, not an implementation detail. The canonicalisation is settled
 *     for the storage path; cross-implementation agreement is still open.
 *   - **It is not a secret.** Anyone can recompute it from public content. It
 *     is an identifier, never a capability — a long URL must not be mistaken
 *     for access control.
 *   - Node ids are in the hash, so regenerating ids changes it even when the
 *     design is identical. Id-independent hashing is graph isomorphism.
 */

/**
 * Recursively sorts object keys so two structurally equal designs serialise
 * identically regardless of the order their properties were built in.
 *
 * Arrays keep their order — element order in `nodes` and `edges` is not
 * semantically meaningful today, but sorting them would require a stable
 * ordering key, and inventing one here would quietly become part of the format.
 */
const canonicalise = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalise);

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
 * `design-diff` decides whether an edge changed, and this file decides whether a
 * design's identity moved; two notions of equality would let a diff report no
 * change to a design whose hash had moved, which is the one contradiction that
 * makes a diff untrustworthy. `diffDesigns` is tested against exactly that.
 */
export const canonicalJson = (value: unknown): string => JSON.stringify(canonicalise(value));

/**
 * The exact bytes that get hashed. Exported because a hash you cannot inspect
 * is a hash you cannot debug — when two designs disagree, this is what you diff.
 */
export function canonicalDesignForm(design: Design): string {
  const semantic = Object.fromEntries(Object.entries(design).filter(([key]) => key !== "layout"));
  return JSON.stringify(canonicalise(semantic));
}

/**
 * SHA-256 via Web Crypto, so the same code runs in the browser and on the
 * server. A Node-only `crypto` import would put this behind a boundary the
 * engine is not allowed to cross.
 */
export async function hashDesign(design: Design): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalDesignForm(design));
  const digest = await crypto.subtle.digest("SHA-256", bytes);

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** The quotable prefix — "design `a3f9c2`" in a PR or an ADR. */
export function shortHash(hash: string): string {
  return hash.slice(0, 6);
}
