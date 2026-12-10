import "client-only";

import { fromDesignDocument, toDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText, toDesignText } from "kzkt/design/format/text";
import { z } from "zod";

import { fail, succeed } from "@/shared/utils/result";

import type { Result } from "@/shared/utils/result";
import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * A visitor's designs, kept in the tab's `sessionStorage` until they sign in (ADR-046).
 *
 * The caller hands in the `Storage`, so a test needs no DOM. The value is a design file's text
 * inside a record, so a design here reads exactly as one in a repository.
 */

const KEY_PREFIX = "kzkt.unsaved.";

const UnsavedRecord = z.strictObject({ text: z.string() });

const keyOf = (name: string): string => `${KEY_PREFIX}${name}`;

export interface UnsavedDesign {
  design: Design;
  workload: WorkloadInput | undefined;
}

export type UnsavedRead =
  | { kind: "found"; unsaved: UnsavedDesign }
  | { kind: "missing" }
  | { kind: "unreadable"; reason: string };

export interface UnsavedListing {
  name: string;
  /** Absent when the stored text no longer reads as a design. */
  title: string | undefined;
}

const NOT_A_DESIGN = "The tab holds something that is not a saved design.";

const parseJson = (text: string): { parsed: true; value: unknown } | { parsed: false } => {
  try {
    return { parsed: true, value: JSON.parse(text) as unknown };
  } catch {
    return { parsed: false };
  }
};

/** What the tab holds for a design, unparsed: a stable value for `useSyncExternalStore`. */
export const readUnsavedSnapshot = (storage: Storage, name: string): string | null =>
  storage.getItem(keyOf(name));

const readText = (stored: string | null): UnsavedRead | { kind: "text"; text: string } => {
  if (stored === null) return { kind: "missing" };

  const json = parseJson(stored);
  const record = json.parsed ? UnsavedRecord.safeParse(json.value) : undefined;
  if (record?.success !== true) return { kind: "unreadable", reason: NOT_A_DESIGN };

  return { kind: "text", text: record.data.text };
};

export const parseUnsavedSnapshot = (stored: string | null): UnsavedRead => {
  const read = readText(stored);
  if (read.kind !== "text") return read;

  try {
    const { document } = parseDesignText(read.text);
    return {
      kind: "found",
      unsaved: { design: fromDesignDocument(document), workload: toWorkload(document) },
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { kind: "unreadable", reason };
  }
};

export const readUnsavedDesign = (storage: Storage, name: string): UnsavedRead =>
  parseUnsavedSnapshot(readUnsavedSnapshot(storage, name));

const QUOTA_MESSAGE = "This tab has no room left to keep the design. Download it to keep a copy.";
const REFUSED_MESSAGE =
  "This browser does not let the tab keep the design. Download it to keep a copy.";

/** Writes a design to the tab under any key, which a visitor's scenario attempt also uses. */
export const writeTabRecord = (
  storage: Storage,
  key: string,
  { design, workload }: UnsavedDesign,
): Result<void> => {
  const text = toDesignText(toDesignDocument(design, workload));
  try {
    storage.setItem(key, JSON.stringify({ text }));
    return succeed(undefined);
  } catch (error) {
    const isQuota = error instanceof DOMException && error.name === "QuotaExceededError";
    return isQuota ? fail(QUOTA_MESSAGE, 507) : fail(REFUSED_MESSAGE, 500);
  }
};

export const writeUnsavedDesign = (
  storage: Storage,
  name: string,
  unsaved: UnsavedDesign,
): Result<void> => writeTabRecord(storage, keyOf(name), unsaved);

export const removeUnsavedDesign = (storage: Storage, name: string): void => {
  storage.removeItem(keyOf(name));
};

/** Every design this tab keeps, by name. */
export const listUnsavedDesigns = (storage: Storage): UnsavedListing[] => {
  const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
  const names = keys
    .filter((key): key is string => key?.startsWith(KEY_PREFIX) === true)
    .map((key) => key.slice(KEY_PREFIX.length));

  return [...names].sort().map((name) => {
    const read = readUnsavedDesign(storage, name);
    return { name, title: read.kind === "found" ? read.unsaved.design.title : undefined };
  });
};
