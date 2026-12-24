import { toCanonicalJson } from "kzkt/design/canonical-form";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * What a design file holds beside its nodes and edges: the traffic, where each card is, and the path
 * of each edge. A diff of two designs reads none of them, so a replay of its edits left them behind.
 */

export interface DesignFileContent {
  design: Design;
  /** Absent in a file that states no traffic, which is no change to it. */
  workload: WorkloadInput | undefined;
}

export interface BesideMerge {
  /** Their design, with the cards and the paths that only my side moved. */
  design: Design;
  workload: WorkloadInput;
  /** My changes that are in it, in the words of the commit log. */
  carried: string[];
  /** My changes that are not, because their side changed the same thing in another way. */
  dropped: string[];
}

export const TRAFFIC_CHANGE = "changed the traffic";
const CARD_CHANGE = "moved nodes";
const PATH_CHANGE = "moved edges";

const isSame = (left: unknown, right: unknown): boolean =>
  toCanonicalJson(left) === toCanonicalJson(right);

type Settled<T> = { value: T; mine: "unchanged" | "carried" | "dropped" };

/** One thing that both sides hold. Mine only where theirs did not move, and never both. */
export const settle = <T>(base: T, mine: T, theirs: T): Settled<T> => {
  if (isSame(base, mine) || isSame(mine, theirs)) return { value: theirs, mine: "unchanged" };
  if (isSame(base, theirs)) return { value: mine, mine: "carried" };
  return { value: theirs, mine: "dropped" };
};

interface SettledPlaces<T> {
  places: Record<string, T>;
  hasCarried: boolean;
  hasDropped: boolean;
}

/** Each place on its own, so two people who moved two cards both keep what they did. */
const settlePlaces = <T>(
  sides: Record<"base" | "mine" | "theirs", Readonly<Record<string, T>> | undefined>,
  sharedIds: readonly string[],
): SettledPlaces<T> => {
  const places: Record<string, T> = { ...sides.theirs };
  const outcomes = sharedIds.map((id) => {
    const settled = settle(sides.base?.[id], sides.mine?.[id], sides.theirs?.[id]);
    if (settled.value === undefined) delete places[id];
    else places[id] = settled.value;
    return settled.mine;
  });
  return {
    places,
    hasCarried: outcomes.includes("carried"),
    hasDropped: outcomes.includes("dropped"),
  };
};

const listSharedIds = (elements: readonly (readonly { id: string }[])[]): string[] => {
  const [first = [], ...rest] = elements.map((each) => each.map(({ id }) => id));
  return first.filter((id) => rest.every((ids) => ids.includes(id)));
};

const withPlaces = (
  design: Design,
  layout: NonNullable<Design["layout"]>,
  routes: NonNullable<Design["routes"]>,
): Design => {
  const { layout: _layout, routes: _routes, ...rest } = design;
  return {
    ...rest,
    ...(Object.keys(layout).length === 0 ? {} : { layout }),
    ...(Object.keys(routes).length === 0 ? {} : { routes }),
  };
};

/** A file with no traffic opens with the default one, so that is what a change to it started from. */
const getStatedOrDefaultWorkload = ({ design, workload }: DesignFileContent): WorkloadInput =>
  workload ?? buildDefaultWorkload(design.nodes[0]?.id ?? "");

/**
 * The traffic, the cards and the paths of two sides that started from `base`. With no base nobody can
 * say which side changed the traffic, so theirs stays and mine is named as dropped.
 */
export const mergeBeside = (
  base: DesignFileContent | undefined,
  mine: { design: Design; workload: WorkloadInput },
  theirs: DesignFileContent,
): BesideMerge => {
  if (base === undefined) {
    const isTheirsKept = theirs.workload !== undefined && !isSame(mine.workload, theirs.workload);
    return {
      design: theirs.design,
      workload: theirs.workload ?? mine.workload,
      carried: [],
      dropped: isTheirsKept ? [TRAFFIC_CHANGE] : [],
    };
  }

  const baseWorkload = getStatedOrDefaultWorkload(base);
  const traffic = settle(baseWorkload, mine.workload, theirs.workload ?? baseWorkload);

  const sides = [base.design, mine.design, theirs.design];
  const cards = settlePlaces(
    { base: base.design.layout, mine: mine.design.layout, theirs: theirs.design.layout },
    listSharedIds(sides.map(({ nodes }) => nodes)),
  );
  const paths = settlePlaces(
    { base: base.design.routes, mine: mine.design.routes, theirs: theirs.design.routes },
    listSharedIds(sides.map(({ edges }) => edges)),
  );

  return {
    design: withPlaces(theirs.design, cards.places, paths.places),
    workload: traffic.value,
    carried: [
      ...(traffic.mine === "carried" ? [TRAFFIC_CHANGE] : []),
      ...(cards.hasCarried ? [CARD_CHANGE] : []),
      ...(paths.hasCarried ? [PATH_CHANGE] : []),
    ],
    dropped: [
      ...(traffic.mine === "dropped" ? [TRAFFIC_CHANGE] : []),
      ...(cards.hasDropped ? [CARD_CHANGE] : []),
      ...(paths.hasDropped ? [PATH_CHANGE] : []),
    ],
  };
};

/** What one side changed beside its nodes and edges, in the words of the commit log. */
export const describeBesideChanges = (
  base: DesignFileContent,
  side: DesignFileContent,
): string[] => {
  const baseWorkload = getStatedOrDefaultWorkload(base);
  const merged = mergeBeside(
    base,
    { design: side.design, workload: side.workload ?? baseWorkload },
    base,
  );
  return merged.carried;
};
