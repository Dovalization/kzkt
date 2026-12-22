import { getParamScope } from "kzkt/registry/component";

import type { ComponentDefinition, Param, SettingScope } from "kzkt/registry/component";

/** One setting of a node's grid: a figure, a p50 and p99 pair, or the rate limit. */
export type SettingItem =
  | { kind: "figure"; spec: Param }
  | { kind: "pair"; specs: readonly [Param, Param] }
  | { kind: "rate-limit"; isPerRequestClass: boolean };

export interface PlacedItem {
  item: SettingItem;
  columnClassName: string;
}

/** The node's sections, in order. A component with fixed replicas has no Fleet. */
export const SECTION_HEADING: Record<SettingScope, string> = {
  node: "Fleet",
  replica: "Performance",
};

const MILLISECONDS_PER_SECOND = 1000;
const SECONDS_FROM_MS = 60 * MILLISECONDS_PER_SECOND;

/** How much (0), how long (1), how it fails (2): from a figure's unit and what it affects. */
const toFieldOrder = (item: SettingItem): 0 | 1 | 2 => {
  if (item.kind === "rate-limit") return 2;
  const spec = item.kind === "pair" ? item.specs[0] : item.spec;
  if (spec.kind === "number" && spec.unit === "ms") return 1;
  if (spec.affects?.includes("errorRate") === true) return 2;
  return 0;
};

const isList = (item: SettingItem): boolean =>
  item.kind === "pair" ||
  (item.kind === "figure" && item.spec.kind === "enum") ||
  (item.kind === "rate-limit" && item.isPerRequestClass);

/**
 * A number takes one column of three, a pair or a list two, and a field of two columns starts a
 * row. Inside how much, the numbers come first in the registry's order, then the lists.
 */
export const placeOnGrid = (items: readonly SettingItem[]): PlacedItem[] => {
  const ordered = [
    ...items.filter((item) => toFieldOrder(item) === 0 && !isList(item)),
    ...items.filter((item) => toFieldOrder(item) === 0 && isList(item)),
    ...items.filter((item) => toFieldOrder(item) === 1),
    ...items.filter((item) => toFieldOrder(item) === 2),
  ];
  return ordered.map((item) => ({
    item,
    columnClassName: isList(item) ? "col-span-4 col-start-1" : "col-span-2",
  }));
};

/** The section of a setting. The rate limit is a field of the node itself. */
export const toSettingScope = (item: SettingItem): SettingScope => {
  if (item.kind === "rate-limit") return "node";
  if (item.kind === "pair") return getParamScope(item.specs[0]) ?? "replica";
  return getParamScope(item.spec) ?? "replica";
};

/** The settings of one section. With fixed replicas there is no Fleet, so every setting is here. */
export const toSectionItems = (
  component: ComponentDefinition,
  items: readonly SettingItem[],
  scope: SettingScope,
): SettingItem[] =>
  component.fixedReplicas === true
    ? scope === "replica"
      ? [...items]
      : []
    : items.filter((item) => toSettingScope(item) === scope);

/** A time whose shipped default is a minute or more shows in seconds. The file keeps ms. */
export const isShownInSeconds = (spec: Param): boolean =>
  spec.kind === "number" && spec.unit === "ms" && spec.default >= SECONDS_FROM_MS;

export const toSecondsScale = (spec: Param): number =>
  isShownInSeconds(spec) ? MILLISECONDS_PER_SECOND : 1;

/** A unit too long for a field of one column. The help and the field's name keep the full word. */
export const SHORT_UNIT: Partial<Record<string, string>> = {
  connections: "conn",
  requests: "req",
};

const PER_REPLICA_SUFFIX = / per replica$/;

/** A label without "per replica", which the section's subtitle says once for every field. */
export const toShortLabel = (label: string): string => label.replace(PER_REPLICA_SUFFIX, "");
