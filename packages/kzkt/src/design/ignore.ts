import type { Design, IgnoreEntry } from "./design";
import type { Command } from "./history";

/** One key for each rule and place, so that two entries of the same are one. */
export const toIgnoreKey = ({ rule, at }: IgnoreEntry): string =>
  at === undefined ? rule : `${rule}\n${at}`;

const compareText = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

/**
 * Sorted by rule and then place, with no entry twice, and with an entry for the whole design in
 * place of the entries of its rule that name a place (FORMAT §5.11).
 */
export const buildIgnoreList = (entries: readonly IgnoreEntry[]): IgnoreEntry[] => {
  const wholeRules = new Set(entries.filter(({ at }) => at === undefined).map(({ rule }) => rule));
  const kept = entries.filter(({ rule, at }) => at === undefined || !wholeRules.has(rule));
  const byKey = new Map(
    kept.map(({ rule, at }) => {
      const entry: IgnoreEntry = at === undefined ? { rule } : { rule, at };
      return [toIgnoreKey(entry), entry] as const;
    }),
  );
  return [...byKey.values()].sort(
    (left, right) =>
      compareText(left.rule, right.rule) || compareText(left.at ?? "", right.at ?? ""),
  );
};

/** The ids that an entry can name in this design. */
export const listPlaceIds = ({ nodes, edges }: Pick<Design, "nodes" | "edges">): Set<string> =>
  new Set([...nodes, ...edges].map(({ id }) => id));

export interface IgnoreRemoval {
  design: Design;
  /** What puts the entries back, in the undo of the command that dropped them. */
  restore: Command[];
}

const buildRemovalWhere = (design: Design, isGone: (at: string) => boolean): IgnoreRemoval => {
  const isDropped = ({ at }: IgnoreEntry) => at !== undefined && isGone(at);
  const dropped = (design.ignore ?? []).filter(isDropped);
  if (dropped.length === 0) return { design, restore: [] };

  return {
    design: withIgnores(
      design,
      (design.ignore ?? []).filter((entry) => !isDropped(entry)),
    ),
    restore: dropped.map((entry) => ({
      op: "setIgnore" as const,
      ...entry,
      isIgnored: true,
      isRestore: true,
    })),
  };
};

/**
 * The design with no entry at these nodes and edges, which are gone from it. An id that another
 * node or edge still has keeps its entry, because a node and a call can have the same id.
 */
export const buildIgnoreRemoval = (design: Design, ids: ReadonlySet<string>): IgnoreRemoval => {
  const kept = listPlaceIds(design);
  return buildRemovalWhere(design, (at) => ids.has(at) && !kept.has(at));
};

/** A call that moves is another connection. A node that has the same id keeps the entry. */
export const buildMovedCallIgnoreRemoval = (design: Design, edgeId: string): IgnoreRemoval => {
  const isNodeToo = design.nodes.some(({ id }) => id === edgeId);
  return buildRemovalWhere(design, (at) => at === edgeId && !isNodeToo);
};

/** Whether `at` is a call that goes between other nodes than these. A node with the id is not one. */
export const isOtherCall = (
  design: Design,
  at: string,
  between: { from: string; to: string },
): boolean => {
  const edge = design.edges.find(({ id }) => id === at);
  const isNodeToo = design.nodes.some(({ id }) => id === at);
  if (edge === undefined || isNodeToo) return false;
  return edge.from.nodeId !== between.from || edge.to.nodeId !== between.to;
};

/** The commands that turn one list into the other: first what goes off, then what comes on. */
export const buildIgnoreSwitches = (
  from: readonly IgnoreEntry[],
  to: readonly IgnoreEntry[],
): Command[] => {
  const fromKeys = new Set(from.map(toIgnoreKey));
  const toKeys = new Set(to.map(toIgnoreKey));
  return [
    ...from
      .filter((entry) => !toKeys.has(toIgnoreKey(entry)))
      .map((entry) => ({ op: "setIgnore" as const, ...entry, isIgnored: false })),
    ...to
      .filter((entry) => !fromKeys.has(toIgnoreKey(entry)))
      .map((entry) => ({
        op: "setIgnore" as const,
        ...entry,
        isIgnored: true,
        isRestore: true,
      })),
  ];
};

/** The design with the list, or with no key where the list is empty. */
export const withIgnores = (design: Design, entries: readonly IgnoreEntry[]): Design => {
  const normalized = buildIgnoreList(entries);
  if (normalized.length > 0) return { ...design, ignore: normalized };
  const { ignore: _removed, ...rest } = design;
  return rest;
};
