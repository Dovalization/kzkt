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
