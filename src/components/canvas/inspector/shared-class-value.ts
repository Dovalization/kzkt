import {
  getRequestClassValue,
  isByRequestClassWrapped,
} from "kzkt/simulation/solver/by-request-class";

import type { ByRequestClass } from "kzkt/simulation/solver/by-request-class";

/**
 * A value is shared when it is bare, or is the mapping's `default`. A class has its own value when
 * the mapping has an entry for it (FORMAT §5.8).
 */
export const hasOwnValue = <T>(value: ByRequestClass<T> | undefined, requestClassId: string) =>
  value !== undefined &&
  isByRequestClassWrapped(value) &&
  Object.hasOwn(value.byRequestClass, requestClassId);

export const getSharedValue = <T>(value: ByRequestClass<T> | undefined): T | undefined =>
  value !== undefined && isByRequestClassWrapped(value) ? value.default : value;

/** A mapping with no entries says no more than its `default`, so it becomes the bare value. */
const buildByRequestClass = <T>(
  entries: Record<string, T>,
  shared: T | undefined,
): ByRequestClass<T> | undefined => {
  if (Object.keys(entries).length === 0) return shared;
  return shared === undefined
    ? { byRequestClass: entries }
    : { byRequestClass: entries, default: shared };
};

const readEntries = <T>(value: ByRequestClass<T> | undefined): Record<string, T> =>
  value !== undefined && isByRequestClassWrapped(value) ? { ...value.byRequestClass } : {};

/** The shared value changed. Every class without its own value follows it. */
export const withSharedValue = <T>(
  value: ByRequestClass<T> | undefined,
  shared: T | undefined,
): ByRequestClass<T> | undefined => buildByRequestClass(readEntries(value), shared);

/** One class's own value changed. No other class changes. */
export const withOwnValue = <T>(
  value: ByRequestClass<T> | undefined,
  requestClassId: string,
  own: T,
): ByRequestClass<T> | undefined =>
  buildByRequestClass({ ...readEntries(value), [requestClassId]: own }, getSharedValue(value));

/**
 * The class takes the shared value again. Where there is no shared value yet, the value that the
 * class shows becomes the shared one, so the link changes nothing on screen.
 */
export const withLinkedClass = <T>(
  value: ByRequestClass<T> | undefined,
  requestClassId: string,
): ByRequestClass<T> | undefined => {
  const entries = readEntries(value);
  const own = entries[requestClassId];
  delete entries[requestClassId];
  return buildByRequestClass(entries, getSharedValue(value) ?? own);
};

/** The class's own value goes, and the class takes the shared value as it is. */
export const withoutOwnValue = <T>(
  value: ByRequestClass<T> | undefined,
  requestClassId: string,
): ByRequestClass<T> | undefined => {
  const entries = readEntries(value);
  delete entries[requestClassId];
  return buildByRequestClass(entries, getSharedValue(value));
};

/**
 * The class takes the value that it shows as its own. Absent where it shows nothing a class can
 * keep, so the value is unchanged.
 */
export const withUnlinkedClass = <T>(
  value: ByRequestClass<T> | undefined,
  requestClassId: string,
  fallback: T | undefined,
): ByRequestClass<T> | undefined => {
  const shown = getRequestClassValue(value, requestClassId) ?? fallback;
  return shown === undefined ? value : withOwnValue(value, requestClassId, shown);
};
