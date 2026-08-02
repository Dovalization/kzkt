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
