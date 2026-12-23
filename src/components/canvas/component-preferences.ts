import "client-only";

import type { Archetype } from "kzkt/registry/component";

/**
 * What this browser remembers about CHOOSING a component. Neither preference is Design data: clearing
 * either loses a convenience and no design.
 *
 * **Not namespaced by account, which is the one difference from `recent.ts`.** What a person adds
 * often is a fact about their habits in components, not about anyone's data, so there is nothing to leak.
 */

/** The ids the 19 components had before they took the names of their files, so the counts of an old id stay with its component. */
const RENAMED_COMPONENT_IDS: ReadonlyMap<string, string> = new Map([
  ["net.api_gateway", "api-gateway"],
  ["compute.app_server", "app-server"],
  ["cache.redis", "cache"],
  ["cache.cdn", "cdn"],
  ["traffic.client", "client"],
  ["storage.archive", "cold-storage"],
  ["stream.log", "event-stream"],
  ["storage.keyvalue", "keyvalue-store"],
  ["net.load_balancer", "load-balancer"],
  ["storage.nosql", "nosql-store"],
  ["storage.object", "object-store"],
  ["stream.topic", "pubsub-topic"],
  ["queue.broker", "queue"],
  ["compute.realtime", "realtime-server"],
  ["storage.search", "search-index"],
  ["net.sidecar", "sidecar"],
  ["storage.sql", "sql-store"],
  ["storage.vector", "vector-store"],
  ["compute.worker", "worker"],
]);

const toCurrentComponentId = (componentId: string): string =>
  RENAMED_COMPONENT_IDS.get(componentId) ?? componentId;

/** The counts under current ids. Two stored ids that are now one add up. */
const toCurrentCounts = (counts: Record<string, number>): Record<string, number> =>
  Object.entries(counts).reduce<Record<string, number>>((current, [componentId, count]) => {
    const currentId = toCurrentComponentId(componentId);
    return { ...current, [currentId]: (current[currentId] ?? 0) + count };
  }, {});

const INSERTIONS_KEY = "kzkt.palette.insertions";
const ADDITIONS_KEY = "kzkt.palette.added";
/** The favourites, which the palette no longer has. Removed from the browser where it is still stored. */
const RETIRED_FAVOURITES_KEY = "kzkt.palette.starred";

/**
 * Every read and write goes through here, and swallows.
 *
 * `localStorage` throws rather than returning null in three ordinary situations
 * — a private window, a browser set to block site data, and a quota that is
 * full — and none of them is a reason for the palette to stop rendering. The
 * failure mode is the preference not sticking, which the user can see for
 * themselves, rather than a canvas that does not load.
 */
const readText = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const read = <T>(key: string, fallback: T): T => {
  const raw = readText(key);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

const write = (key: string, value: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage refused. The preference is lost and nothing else is.
  }
};

const forget = (key: string): void => {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage refused. The key stays, and nothing reads it.
  }
};

/** How many components "Frequently used" lists, and how many different ones must be added before it shows. */
export const FREQUENTLY_USED_COUNT = 3;

/** Each component added in this browser and how often, the one added last at the end. */
type Additions = [componentId: string, count: number][];

/**
 * The components added most often, as an external store React can subscribe to.
 *
 * `useSyncExternalStore` rather than reading into state in an effect: `localStorage` is an external
 * system, and this is the primitive for reading one without a hydration mismatch. The snapshot is
 * CACHED against the stored text, because React compares snapshots by reference: the same text
 * gives the same array, and a palette that opens reads what is stored now.
 */
const NONE: readonly string[] = [];
const cache: { storedText: string | null; frequentlyUsed: readonly string[] } = {
  storedText: null,
  frequentlyUsed: NONE,
};
const listeners = new Set<() => void>();

const announce = (): void => {
  for (const listener of listeners) listener();
};

/** Most often first; of two with the same count, the one added later. */
const findFrequentlyUsed = (additions: Additions): readonly string[] => {
  if (additions.length < FREQUENTLY_USED_COUNT) return NONE;

  return additions
    .map(([componentId, count], position) => ({ componentId, count, position }))
    .sort((left, right) => right.count - left.count || right.position - left.position)
    .slice(0, FREQUENTLY_USED_COUNT)
    .map(({ componentId }) => componentId);
};

/** `storage` fires in the OTHER tabs when one of them writes, so an addition in a second window shows here too. */
export const subscribeToFrequentlyUsed = (listener: () => void): (() => void) => {
  forget(RETIRED_FAVOURITES_KEY);
  listeners.add(listener);

  const onStorage = (event: StorageEvent) => {
    if (event.key !== ADDITIONS_KEY && event.key !== null) return;
    announce();
  };
  window.addEventListener("storage", onStorage);

  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
};

/** The ids of the components added most often in this browser, or none before three different ones were added. */
export const getFrequentlyUsedSnapshot = (): readonly string[] => {
  const storedText = readText(ADDITIONS_KEY);
  if (storedText === cache.storedText) return cache.frequentlyUsed;

  cache.storedText = storedText;
  cache.frequentlyUsed = findFrequentlyUsed(read<Additions>(ADDITIONS_KEY, []));
  return cache.frequentlyUsed;
};

/** Nothing is frequently used where the store cannot be read — the server included. */
export const getFrequentlyUsedServerSnapshot = (): readonly string[] => NONE;

/** One more addition of `componentId`, however it was added. */
export const recordAddition = (componentId: string): void => {
  const additions = read<Additions>(ADDITIONS_KEY, []);
  const count = additions.find(([storedId]) => storedId === componentId)?.[1] ?? 0;
  const next: Additions = [
    ...additions.filter(([storedId]) => storedId !== componentId),
    [componentId, count + 1],
  ];

  write(ADDITIONS_KEY, next);
  announce();
};

/**
 * How often each component has been inserted, per the archetype it was inserted
 * FROM.
 *
 * Keyed on the source archetype rather than on the source node, and that is the
 * whole of what makes it useful. A node id is unique to one design, so counting
 * against it would learn nothing that transfers; "what usually follows a
 * service" is a habit, and it is the same habit in every design somebody opens.
 *
 * A count rather than a recency list, because the question the menu asks is
 * "what do you usually reach for here", and one experiment should not outrank
 * something chosen twenty times.
 */
type Insertions = Partial<Record<Archetype, Record<string, number>>>;

/** What has been inserted from this archetype before, most-used first. */
export const readInsertionCounts = (from: Archetype): ReadonlyMap<string, number> =>
  new Map(Object.entries(toCurrentCounts(read<Insertions>(INSERTIONS_KEY, {})[from] ?? {})));

/** One more insertion of `componentId`, from a port on `from`. */
export const recordInsertion = (from: Archetype, componentId: string): void => {
  const all = read<Insertions>(INSERTIONS_KEY, {});
  const forArchetype = toCurrentCounts(all[from] ?? {});

  write(INSERTIONS_KEY, {
    ...all,
    [from]: { ...forArchetype, [componentId]: (forArchetype[componentId] ?? 0) + 1 },
  });
};
