import type { Design, IgnoreEntry } from "./design";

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

/** The list with no entry that names one of these nodes or edges. */
export const withoutIgnoresAt = (
  entries: readonly IgnoreEntry[],
  removedIds: ReadonlySet<string>,
): IgnoreEntry[] => entries.filter(({ at }) => at === undefined || !removedIds.has(at));

/** The design with the list, or with no key where the list is empty. */
export const withIgnores = (design: Design, entries: readonly IgnoreEntry[]): Design => {
  const normalized = buildIgnoreList(entries);
  if (normalized.length > 0) return { ...design, ignore: normalized };
  const { ignore: _removed, ...rest } = design;
  return rest;
};
