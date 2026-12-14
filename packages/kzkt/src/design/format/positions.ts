import { isMap, isNode, isScalar, isSeq } from "yaml";

import type { Document, LineCounter } from "yaml";

export interface SourcePosition {
  /** 1-based, as an editor and a forge both count. */
  line: number;
  column: number;
}

/**
 * Keyed by the same path a `FormatError` names — `nodes.zeta.replicas`,
 * `workload.profiles.peak.requestClasses.reads` — so a refusal and a position are lookups of one
 * string rather than two spellings of one location.
 */
export type PositionMap = ReadonlyMap<string, SourcePosition>;

/**
 * What a path points AT: the key of a mapping entry, and the item itself in a
 * sequence, which has no key. Pointing at the key rather than the value is what
 * makes an annotation land on `replicas: 3` rather than on the `3`.
 */
export function buildPositionsIn(document: Document, lineCounter: LineCounter): PositionMap {
  const positions = new Map<string, SourcePosition>();

  const toPosition = (offset: number | undefined): SourcePosition | undefined => {
    if (offset === undefined) return undefined;
    const { line, col } = lineCounter.linePos(offset);
    return { line, column: col };
  };

  const record = (path: string, node: unknown): void => {
    const position = toPosition(isNode(node) ? node.range?.[0] : undefined);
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
