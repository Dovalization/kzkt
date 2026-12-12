/**
 * Two representations of "a value per traffic request class," and the reads/writes
 * for both.
 *
 * `ByRequestClass<T>` is the DESIGN-time shape — a schema field that is either a
 * plain `T` or a per request class wrapper, so a uniform value stays a plain number
 * and only a genuinely per request class one pays for the wrapper. Every read goes
 * through `getRequestClassValue`, because the fallback order — named request class, then
 * `default`, then nothing — is the sort of thing three call sites would each
 * get slightly wrong.
 *
 * `RequestClassRates` is the SOLVER's live shape — a `Map<string, number>` of
 * request rates the walk carries round to round, never resolved from a
 * schema and never wrapped. Grouped in this file with `ByRequestClass<T>` because
 * both answer "read or combine a per request class value," just for two different
 * representations, and both are used everywhere else in `solver/`.
 */
/**
 * Optionals are spelled `| undefined` to match what Zod infers under
 * `exactOptionalPropertyTypes`, where `default?: T` and `default?: T | undefined`
 * are different types and refuse to line up.
 */
export type ByRequestClass<T> = T | { byRequestClass: Record<string, T>; default?: T | undefined };

export const isByRequestClassWrapped = <T>(
  value: ByRequestClass<T>,
): value is { byRequestClass: Record<string, T>; default?: T | undefined } =>
  typeof value === "object" && value !== null && "byRequestClass" in value;

export function getRequestClassValue<T>(
  value: ByRequestClass<T> | undefined,
  requestClassId: string,
): T | undefined {
  if (value === undefined) return undefined;
  if (!isByRequestClassWrapped(value)) return value;

  return value.byRequestClass[requestClassId] ?? value.default;
}

/** The same read with a stated fallback, for the many places absence means one. */
export const getRequestClassValueOr = <T>(
  value: ByRequestClass<T> | undefined,
  requestClassId: string,
  fallback: T,
): T => getRequestClassValue(value, requestClassId) ?? fallback;

/**
 * Every value declared, regardless of wrapping, with no request class to key on.
 *
 * For the questions that are about the field rather than about a request class: does
 * this edge declare a retry at all, does any request class fan out past one, is
 * there a timeout anywhere. Answering those through `getRequestClassValue` means
 * inventing a request class id to ask about, which is how "declared for some
 * request class" quietly becomes "declared for the request class I happened to name".
 *
 * Empty means the field is absent — which is what `hasTimeout: false` is
 * asking, and why absence has to be readable rather than merely falsy.
 */
export const listDeclaredValues = <T>(value: ByRequestClass<T> | undefined): T[] => {
  if (value === undefined) return [];
  if (!isByRequestClassWrapped(value)) return [value];

  return [
    ...Object.values(value.byRequestClass),
    ...(value.default === undefined ? [] : [value.default]),
  ];
};

/**
 * Every request class's EFFECTIVE value, materialised — whatever `getRequestClassValue` would
 * answer for each, with the request classes it answers nothing for left out.
 *
 * The inverse of the read, and the thing writing one request class correctly needs:
 * a uniform scalar means "3 for everyone", so editing one request class has to say
 * so about the others rather than let them fall off.
 */
const spreadAcross = <T>(
  value: ByRequestClass<T> | undefined,
  requestClassIds: readonly string[],
): Record<string, T> =>
  Object.fromEntries(
    requestClassIds
      .map(
        (requestClassId) => [requestClassId, getRequestClassValue(value, requestClassId)] as const,
      )
      .filter((entry): entry is readonly [string, T] => entry[1] !== undefined),
  );

/**
 * One request class's value, changed, with every other request class left exactly as it
 * read before. `undefined` clears the request class rather than setting it.
 *
 * This lived in the edge inspector and dropped a uniform scalar on the floor:
 * editing fan-out for reads on an edge declaring `fanout: 3` left writes
 * falling back to 1, silently, because a scalar was replaced by a wrapper that
 * mentioned only the request class being edited. Invisible with one request class, and
 * reproducible in the browser the day a second one could exist.
 *
 * The scalar is materialised across the declared request classes rather than kept as
 * `default`, and that is the whole design. `default` looks like the tidier
 * answer and makes clearing a single request class impossible: `getRequestClassValue` reads
 * an absent key AS the default, so removing one would restore the value the
 * removal was meant to take away — which is the difference between "no
 * timeout on reads" and "the old timeout on reads".
 *
 * No collapse back to a scalar when every request class agrees. It would keep
 * documents smaller and make an edited-then-restored edge hash identical to
 * an untouched one, but a correct uniformity test needs deep equality for
 * `RetryPolicy` and a shallow one would work for numbers and quietly never
 * fire for objects — worse than not doing it.
 */
export function mergeByRequestClass<T>(
  current: ByRequestClass<T> | undefined,
  requestClassId: string,
  value: T | undefined,
  requestClassIds: readonly string[],
): ByRequestClass<T> | undefined {
  const merged = spreadAcross(current, requestClassIds);

  if (value === undefined) delete merged[requestClassId];
  else merged[requestClassId] = value;

  return Object.keys(merged).length > 0 ? { byRequestClass: merged } : undefined;
}

/**
 * Per request class request rates at a node — the vector this solver never collapses
 * to a scalar, per invariant 2.
 */
export type RequestClassRates = Map<string, number>;

/** Every request class's rate in the map, summed to one number. */
export const sumRps = (rates: RequestClassRates): number => {
  const total = { rps: 0 };
  rates.forEach((rate) => {
    total.rps += rate;
  });
  return total.rps;
};

/**
 * The write half of the same vector. Reads are the remainder, so a caller
 * wanting both takes this and `sumRps` rather than a second walk.
 */
export const writeRate = (
  rates: RequestClassRates,
  writeRequestClassIds: ReadonlySet<string>,
): number => {
  const total = { rps: 0 };
  rates.forEach((rate, requestClassId) => {
    if (writeRequestClassIds.has(requestClassId)) total.rps += rate;
  });
  return total.rps;
};

/**
 * One node's per request class rates, empty when the map does not mention it.
 *
 * These maps are keyed by node and total over the design in practice, but
 * `Map.get` cannot say so, so call sites were spelling `x.get(id) ?? new Map()`
 * — naming the absent case at every read of a value that is always there. A
 * node nothing reaches carries nothing, which is the same answer.
 */
export const getRatesAt = (
  nodeId: string,
  byNode: ReadonlyMap<string, RequestClassRates>,
): RequestClassRates => byNode.get(nodeId) ?? new Map<string, number>();

/** Every request class's rate at one node, summed. `0` for a node nothing reaches. */
export const scaleRates = (rates: RequestClassRates, factor: number): RequestClassRates =>
  new Map([...rates].map(([requestClassId, rate]) => [requestClassId, rate * factor]));

export const sumRpsAt = (nodeId: string, byNode: ReadonlyMap<string, RequestClassRates>): number =>
  sumRps(getRatesAt(nodeId, byNode));

/** Adds `amount` to one request class's entry in `rates`, starting from `0` if it has none yet. */
export const addRequestClassRate = (
  rates: RequestClassRates,
  requestClassId: string,
  amount: number,
): void => {
  rates.set(requestClassId, (rates.get(requestClassId) ?? 0) + amount);
};
