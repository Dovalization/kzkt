import "client-only";

import type { Archetype } from "kzkt/registry/component";

/**
 * What this browser remembers about CHOOSING a component.
 *
 * Two preferences, one module, because they are the same category and the same
 * test: neither is Design data. Invariant 12 bans storage that lets somebody use
 * the tool across a reload with no account, and names the carve-out this sits in
 * — "which panel is open, the grid step, theme". Clearing either loses a
 * convenience and no design: every component is still in the palette, in the
 * registry's own order.
 *
 * `localStorage` and not the workspace's IndexedDB, for the reason
 * `workspace/storage/recent.ts` gives about the branch memory: putting a
 * preference beside a repository makes it look like part of one, and a reader
 * would have to ask whether it is committed. It is not, and it should not look
 * like it might be.
 *
 * **Not namespaced by account, which is the one difference from `recent.ts`.**
 * That file namespaces because two accounts on one browser must not see each
 * other's designs. A starred component is a fact about a person's taste in
 * components, not about anyone's data — there is nothing to leak, and sharing
 * it across accounts on one machine is the behaviour somebody would expect.
 */

/** The ids the 19 components had before they took the names of their files, so a component starred under one keeps its star. */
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

const FAVOURITES_KEY = "kzkt.palette.starred";
const INSERTIONS_KEY = "kzkt.palette.insertions";

/**
 * Every read and write goes through here, and swallows.
 *
 * `localStorage` throws rather than returning null in three ordinary situations
 * — a private window, a browser set to block site data, and a quota that is
 * full — and none of them is a reason for the palette to stop rendering. The
 * failure mode is the preference not sticking, which the user can see for
 * themselves, rather than a canvas that does not load.
 */
const read = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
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

/**
 * The favourite components, as an external store React can subscribe to.
 *
 * `useSyncExternalStore` rather than reading into state in an effect, which is
 * the shape the hooks rule rejects and rejects correctly: `localStorage` is an
 * external system, and this is the primitive for reading one without a
 * hydration mismatch. The server has no `localStorage`, so `serverSnapshot`
 * hands back an empty set and the stars arrive on the client's first commit.
 *
 * The snapshot is CACHED, and it has to be. `getSnapshot` is called on every
 * render and React compares by reference, so parsing a fresh `Set` each time
 * would never compare equal and would re-render forever.
 */
const EMPTY: ReadonlySet<string> = new Set();

/**
 * A const-owned holder rather than a `let`, which the lint rule asks for and
 * which is also the honest shape: the cache is one mutable slot, and naming it
 * as one keeps the mutation in a single place.
 */
const cache: { favourites: ReadonlySet<string> | undefined } = { favourites: undefined };
const listeners = new Set<() => void>();

const announce = (): void => {
  for (const listener of listeners) listener();
};

/**
 * Cross-tab too. `storage` fires in the OTHER tabs when one of them writes, so
 * starring something in a second window is reflected here rather than sitting
 * stale until a reload.
 */
export const subscribeToFavourites = (listener: () => void): (() => void) => {
  listeners.add(listener);

  const onStorage = (event: StorageEvent) => {
    if (event.key !== FAVOURITES_KEY) return;
    cache.favourites = undefined;
    announce();
  };
  window.addEventListener("storage", onStorage);

  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
};

/** The ids of the components marked as favourites in this browser. */
export const getFavouritesSnapshot = (): ReadonlySet<string> => {
  cache.favourites ??= new Set(read<string[]>(FAVOURITES_KEY, []).map(toCurrentComponentId));
  return cache.favourites;
};

/** No component is a favourite anywhere the store cannot be read — the server included. */
export const getFavouritesServerSnapshot = (): ReadonlySet<string> => EMPTY;

/** A favourite stops being one, and back. */
export const toggleStar = (componentId: string): void => {
  const next = new Set(getFavouritesSnapshot());
  if (!next.delete(componentId)) next.add(componentId);

  cache.favourites = next;
  write(FAVOURITES_KEY, [...next]);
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
