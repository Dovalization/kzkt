import { isMap, isNode, isScalar, isSeq } from "yaml";

import type { Document, LineCounter } from "yaml";

/**
 * Where each value sat in the file it was parsed from.
 *
 * Nothing in Phase 19 reads this, which is the whole reason to build it now.
 * The CI gate wants an annotation that points at `checkout.design.yaml:47`
 * rather than at the file, and that is most of the difference between a gate a team
 * leaves on and one they mute — but retaining positions is cheap while the
 * parser is being written and expensive once the parse path has consumers.
 * `docs/MILESTONE-19.md` has the argument; `tests/format/text.test.ts` is what
 * stops an unread field rotting.
 *
 * A migrated document has no position map at all rather than an approximate
 * one (`docs/FORMAT.md` §8.4): a line number that is sometimes wrong is worse
 * than none, because a reader who follows one to the wrong field stops trusting
 * all of them and cannot tell which kind they are looking at.
 */

export interface SourcePosition {
  /** 1-based, as an editor and a forge both count. */
  line: number;
  column: number;
}

/**
 * Keyed by the same path a `FormatError` names — `nodes.zeta.replicas`,
 * `profiles.peak.segments[0]` — so a refusal and a position are lookups of one
 * string rather than two spellings of one location.
 */
export type PositionMap = ReadonlyMap<string, SourcePosition>;

/**
 * What a path points AT: the key of a mapping entry, and the item itself in a
 * sequence, which has no key. Pointing at the key rather than the value is what
 * makes an annotation land on `replicas: 3` rather than on the `3`.
 */
export function positionsIn(document: Document, lineCounter: LineCounter): PositionMap {
  const positions = new Map<string, SourcePosition>();

  const at = (offset: number | undefined): SourcePosition | undefined => {
    if (offset === undefined) return undefined;
    const { line, col } = lineCounter.linePos(offset);
    return { line, column: col };
  };

  const record = (path: string, node: unknown): void => {
    const position = at(isNode(node) ? node.range?.[0] : undefined);
    if (position !== undefined) positions.set(path, position);
  };

  const walk = (node: unknown, prefix: string): void => {
    if (isMap(node)) {
      node.items.forEach((pair) => {
        if (!isScalar(pair.key)) return;
        const path = prefix === "" ? String(pair.key.value) : `${prefix}.${String(pair.key.value)}`;
        record(path, pair.key);
        walk(pair.value, path);
      });
      return;
    }

    if (isSeq(node)) {
      node.items.forEach((item, index) => {
        const path = `${prefix}[${index}]`;
        record(path, item);
        walk(item, path);
      });
    }
  };

  walk(document.contents, "");
  return positions;
}
