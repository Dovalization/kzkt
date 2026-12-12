import type { RequestClass } from "kzkt/simulation/workload";

const NUMBERED_ID = /^(?:request-class|segment)-(\d+)$/;

/**
 * One past the highest `request-class-N` already declared. A design written before the rename holds
 * `segment-N` ids, so the counter reads both prefixes and a new id never clashes with an old one.
 *
 * Ids are minted here and never typed, so this only has to avoid colliding with
 * its own past output. A workload carrying hand-authored ids — a fixture's
 * `read` and `write` — contributes no number and is stepped over rather than
 * renamed, because renaming one is exactly what would unhook a `carries`.
 */
export const buildRequestClassId = (existing: readonly RequestClass[]): string => {
  const numbered = existing
    .map((each) => Number(NUMBERED_ID.exec(each.id)?.[1]))
    .filter((value) => Number.isFinite(value));

  return `request-class-${(Math.max(0, ...numbered) + 1).toString()}`;
};
