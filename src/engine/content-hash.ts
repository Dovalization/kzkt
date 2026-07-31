import type { Scene } from "./schema";

/**
 * A content hash over the canonical semantic form of a scene.
 *
 * `layout` is excluded, which is the whole point: nudging a node four pixels
 * must not change a design's identity. Rearranging is not redesigning.
 *
 * That one exclusion pays for two things at once — `SceneDiff` compares exactly
 * this form, so equal hashes mean an empty diff, and semantically identical
 * history entries collapse without special handling.
 *
 * This hash covers the scene and nothing else, which makes it the answer to
 * *which design is this*. The solve cache asks a different question and needs a
 * different key: scene ⊕ workload ⊕ registry, since the same topology under
 * twice the traffic is a different answer. That is `solveKey`, and it arrives
 * with the solver. Folding the workload in here instead would mean a design had
 * no identity until someone had set one, and would change a design's identity
 * every time the traffic slider moved.
 *
 * Two limits, both accepted rather than overlooked:
 *
 *   - Node ids are in the hash, so regenerating ids changes it even when the
 *     design is identical. Id-independent hashing is graph isomorphism.
 *   - **It is not a secret.** Anyone can recompute it from public content. It
 *     is an identifier, never a capability — a long URL must not be mistaken
 *     for access control.
 *
 * `docs/SCHEMA.md` lists the canonicalisation spec as open, and it still is for
 * *cross-implementation* agreement. What is settled here is the storage path:
 * this function is deterministic, and changing it invalidates every stored
 * hash, so treat it as a format decision rather than an implementation detail.
 */

/**
 * Recursively sorts object keys so two structurally equal scenes serialise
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
        throw new Error(`Cannot hash a scene containing a non-finite number: ${String(value)}`);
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
 * The exact bytes that get hashed. Exported because a hash you cannot inspect
 * is a hash you cannot debug — when two scenes disagree, this is what you diff.
 */
export function canonicalSceneForm(scene: Scene): string {
  const semantic = Object.fromEntries(Object.entries(scene).filter(([key]) => key !== "layout"));
  return JSON.stringify(canonicalise(semantic));
}

/**
 * SHA-256 via Web Crypto, so the same code runs in the browser and on the
 * server. A Node-only `crypto` import would put this behind a boundary the
 * engine is not allowed to cross.
 */
export async function hashScene(scene: Scene): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalSceneForm(scene));
  const digest = await crypto.subtle.digest("SHA-256", bytes);

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** The quotable prefix — "design `a3f9c2`" in a PR or an ADR. */
export function shortHash(hash: string): string {
  return hash.slice(0, 6);
}
