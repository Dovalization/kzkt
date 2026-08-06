/**
 * Reading a `byClass` value.
 *
 * The schema spells these as `T | { byClass: Record<string, T>; default?: T | undefined }`
 * so a uniform value stays a plain number and only a genuinely per-class one
 * pays for the wrapper. Every read goes through here, because the fallback
 * order — named class, then `default`, then nothing — is the sort of thing
 * three call sites would each get slightly wrong.
 */
/**
 * Optionals are spelled `| undefined` to match what Zod infers under
 * `exactOptionalPropertyTypes`, where `default?: T` and `default?: T | undefined`
 * are different types and refuse to line up.
 */
export type ByClass<T> = T | { byClass: Record<string, T>; default?: T | undefined };

export const isByClassWrapped = <T>(
  value: ByClass<T>,
): value is { byClass: Record<string, T>; default?: T | undefined } =>
  typeof value === "object" && value !== null && "byClass" in value;

export function forClass<T>(value: ByClass<T> | undefined, classId: string): T | undefined {
  if (value === undefined) return undefined;
  if (!isByClassWrapped(value)) return value;

  return value.byClass[classId] ?? value.default;
}

/** The same read with a stated fallback, for the many places absence means one. */
export const forClassOr = <T>(value: ByClass<T> | undefined, classId: string, fallback: T): T =>
  forClass(value, classId) ?? fallback;

/**
 * Every value declared, regardless of wrapping, with no class to key on.
 *
 * For the questions that are about the field rather than about a class: does
 * this edge declare a retry at all, does any class fan out past one, is there a
 * timeout anywhere. Answering those through `forClass` means inventing a class
 * id to ask about, which is how "declared for some class" quietly becomes
 * "declared for the class I happened to name".
 *
 * Empty means the field is absent — which is what `hasTimeout: false` is
 * asking, and why absence has to be readable rather than merely falsy.
 */
export const declaredValues = <T>(value: ByClass<T> | undefined): T[] => {
  if (value === undefined) return [];
  if (!isByClassWrapped(value)) return [value];

  return [...Object.values(value.byClass), ...(value.default === undefined ? [] : [value.default])];
};

/**
 * Every class's EFFECTIVE value, materialised — whatever `forClass` would
 * answer for each, with the classes it answers nothing for left out.
 *
 * The inverse of the read, and the thing writing one class correctly needs:
 * a uniform scalar means "3 for everyone", so editing one class has to say so
 * about the others rather than let them fall off.
 */
const spreadAcross = <T>(
  value: ByClass<T> | undefined,
  classIds: readonly string[],
): Record<string, T> =>
  Object.fromEntries(
    classIds
      .map((classId) => [classId, forClass(value, classId)] as const)
      .filter((entry): entry is readonly [string, T] => entry[1] !== undefined),
  );

/**
 * One class's value, changed, with every other class left exactly as it read
 * before. `undefined` clears the class rather than setting it.
 *
 * This lived in the edge inspector and dropped a uniform scalar on the floor:
 * editing fan-out for reads on an edge declaring `fanout: 3` left writes
 * falling back to 1, silently, because a scalar was replaced by a wrapper that
 * mentioned only the class being edited. Invisible with one class, and
 * reproducible in the browser the day a second one could exist.
 *
 * The scalar is materialised across the declared classes rather than kept as
 * `default`, and that is the whole design. `default` looks like the tidier
 * answer and makes clearing a single class impossible: `forClass` reads an
 * absent key AS the default, so removing one would restore the value the
 * removal was meant to take away — which is the difference between "no timeout
 * on reads" and "the old timeout on reads".
 *
 * No collapse back to a scalar when every class agrees. It would keep documents
 * smaller and make an edited-then-restored edge hash identical to an untouched
 * one, but a correct uniformity test needs deep equality for `RetryPolicy` and
 * a shallow one would work for numbers and quietly never fire for objects —
 * worse than not doing it.
 */
export function mergeByClass<T>(
  current: ByClass<T> | undefined,
  classId: string,
  value: T | undefined,
  classIds: readonly string[],
): ByClass<T> | undefined {
  const merged = spreadAcross(current, classIds);

  if (value === undefined) delete merged[classId];
  else merged[classId] = value;

  return Object.keys(merged).length > 0 ? { byClass: merged } : undefined;
}
