import { Document, LineCounter, parseDocument, Scalar, visit } from "yaml";

import { refuseNonFiniteNumbers, refuseSecretKeys } from "./checks";
import {
  DESIGN_FILE,
  DesignDocument,
  LAYOUT_FILE,
  LayoutDocument,
  WORKLOAD_FILE,
  WorkloadDocument,
} from "./document";
import { FormatError } from "./errors";
import { DESIGN_SCHEMA, LAYOUT_SCHEMA, migrateToLatest, WORKLOAD_SCHEMA } from "./migrate";
import { positionsIn } from "./positions";

import type { VersionedSchema } from "./migrate";
import type { PositionMap } from "./positions";
import type { z } from "zod";

/**
 * A document ↔ the bytes on disk, and the only module here that knows YAML.
 *
 * **The `yaml` dependency stops at this file, and callers reach it through a
 * dynamic `import()`.** That is the treatment `import-form.tsx` already gives
 * the same parser — see `kubernetes-import/manifest.ts` — and it keeps ~40KB
 * off every page load for a cost that falls on whoever opens a design from a
 * repository. The split point is the caller's `import()`, not an async
 * function in here, which is why everything below is synchronous.
 *
 * Emission is pinned harder than "valid YAML" because `docs/FORMAT.md` exists
 * to be implemented twice: two libraries' ideas of when a string needs quotes
 * differ, and the first time they disagree is a design that round-trips
 * through one tool and changes under the other. §4.1 and §4.7 are the rules,
 * and `scalarStyle` is where they are enforced rather than inherited.
 */

export interface ParsedDocument<T> {
  document: T;
  /**
   * Absent when the document was migrated — `docs/FORMAT.md` §8.4.
   *
   * A migration rewrites values, so the positions describe a file that is no
   * longer what was parsed. A line number that is sometimes wrong is worse than
   * none: a reader who follows one to the wrong field stops trusting all of
   * them and has no way to tell which kind they are looking at. The two absences
   * are correlated on purpose — this is missing exactly when `migratedFrom` is
   * present, which is how a report knows to annotate at file level and say so.
   */
  positions: PositionMap | undefined;
  /** The version the file declared, when that was not the current one. */
  migratedFrom: number | undefined;
}

/** `lineWidth: 0` disables folding, which is a formatting decision a writer must not make. */
const STRINGIFY = { indent: 2, lineWidth: 0 } as const;

/**
 * A plain scalar every conforming reader agrees is a string — `docs/FORMAT.md`
 * §4.7, which is stricter than "valid unquoted YAML" on purpose.
 *
 * The case that shows why: `yaml` writes the string `"yes"` unquoted, because
 * YAML 1.2's core schema says a plain `yes` is a string. A YAML 1.1 reader —
 * which is most of them outside JavaScript — reads it as `true`. Quoting
 * anything that could be read as a keyword or a number costs a pair of
 * characters and removes the class of bug entirely.
 */
const PLAIN_SAFE = /^[A-Za-z0-9][A-Za-z0-9 _.\-/@]*$/;

const RESERVED = new Set(["true", "false", "null", "yes", "no", "on", "off", "y", "n", "~"]);

const isPlainSafe = (value: string): boolean =>
  PLAIN_SAFE.test(value) &&
  !value.endsWith(" ") &&
  !RESERVED.has(value.toLowerCase()) &&
  Number.isNaN(Number(value));

/**
 * A block scalar is only reachable when no line needs whitespace it cannot
 * keep: a trailing space inside one survives the round trip and violates §4.1's
 * "no other trailing whitespace", and a leading one forces an explicit
 * indentation indicator — a second thing for a second implementation to get
 * wrong. Both fall through to a double-quoted scalar, which is exact.
 */
const isBlockSafe = (value: string): boolean =>
  value.includes("\n") && !/[ \t]$/m.test(value) && !/^[ \t]/m.test(value);

const scalarStyle = (value: string): Scalar.Type => {
  if (isBlockSafe(value)) return Scalar.BLOCK_LITERAL;
  return isPlainSafe(value) ? Scalar.PLAIN : Scalar.QUOTE_DOUBLE;
};

/**
 * `-0` becomes `0` here rather than in `document.ts` (§4.5): in memory the two
 * are the same number and `JSON.stringify` already writes both as `0`, so a
 * text writer is the only layer where the distinction is observable at all —
 * and `yaml` does emit `-0` given one.
 */
const style = (document: Document): void => {
  visit(document, {
    Scalar(_key, node) {
      if (Object.is(node.value, -0)) {
        node.value = 0;
        return;
      }
      if (typeof node.value === "string") node.type = scalarStyle(node.value);
    },
  });
};

const emit = (value: unknown): string => {
  const document = new Document(value, { aliasDuplicateObjects: false });
  style(document);
  return document.toString(STRINGIFY);
};

export const toDesignText = (document: DesignDocument): string => emit(document);
export const toLayoutText = (document: LayoutDocument): string => emit(document);
export const toWorkloadText = (document: WorkloadDocument): string => emit(document);

/** `nodes.zeta.replicas`, `profiles.peak.segments[0]` — the spelling a `FormatError` uses. */
const pathOf = (segments: readonly PropertyKey[]): string =>
  segments
    .map((segment) => (typeof segment === "number" ? `[${segment}]` : `.${String(segment)}`))
    .join("")
    .replace(/^\./, "");

/**
 * The first problem, with a count of the rest.
 *
 * One `FormatError` carries one path, and the first problem is the one a reader
 * acts on. Reporting every issue at once is what `kzkt check` will want, and it
 * can have a type that carries them when there is a consumer for it — inventing
 * one here would be a shape designed against no caller.
 */
const schemaFailure = (file: string, error: z.ZodError): FormatError => {
  const [first, ...rest] = error.issues;
  const trailer = rest.length === 0 ? "" : ` (and ${rest.length} more)`;
  return new FormatError(
    file,
    pathOf(first?.path ?? []),
    `${first?.message ?? "did not match the schema"}${trailer}`,
  );
};

/**
 * Text → a document of the current version, in the one order that works.
 *
 * Syntax, then the numbers, then the version, then the shape. The version has
 * to come before Zod (§8.1 rule 2), and the non-finite walk has to come before
 * the version, so that the path it names is a path into the file the reader is
 * looking at rather than into whatever a migration turned it into.
 *
 * **The three wrappers below are the API; this is exported so that the version
 * machinery can be exercised before a second version exists.** Every shipped
 * schema is at `@1` with an empty chain, so migrating — and therefore §8.4's
 * dropped position map — is unreachable through them, and a rule nothing can
 * reach is a rule nothing has checked. A test passes a synthetic schema here
 * and gets the production path rather than a rehearsal of it.
 */
export const parseVersionedText = <T>(
  zodSchema: z.ZodType<T>,
  versioned: VersionedSchema,
  file: string,
  text: string,
): ParsedDocument<T> => {
  const lineCounter = new LineCounter();
  const parsed = parseDocument(text, { lineCounter });

  // Duplicate keys are in here too, which is §4.3's uniqueness rule enforced by
  // the parser's own default rather than by a pass of ours.
  const [failure] = parsed.errors;
  if (failure !== undefined) {
    throw new FormatError(file, "", failure.message.split("\n")[0]?.replace(/:$/, "") ?? "");
  }

  const value: unknown = parsed.toJS();
  refuseNonFiniteNumbers(value, file);

  const migrated = migrateToLatest(versioned, file, value);

  const result = zodSchema.safeParse(migrated.value);
  if (!result.success) throw schemaFailure(file, result.error);

  return {
    document: result.data,
    positions: migrated.migratedFrom === undefined ? positionsIn(parsed, lineCounter) : undefined,
    migratedFrom: migrated.migratedFrom,
  };
};

/**
 * The secret check runs here rather than inside the shared core, because it is
 * about `nodes[].params` and only a design has those (§4.8). After Zod, so the
 * key it names is a key that survived parsing.
 */
export const parseDesignText = (text: string): ParsedDocument<DesignDocument> => {
  const parsed = parseVersionedText(DesignDocument, DESIGN_SCHEMA, DESIGN_FILE, text);
  refuseSecretKeys(parsed.document.nodes, DESIGN_FILE);
  return parsed;
};

export const parseLayoutText = (text: string): ParsedDocument<LayoutDocument> =>
  parseVersionedText(LayoutDocument, LAYOUT_SCHEMA, LAYOUT_FILE, text);

export const parseWorkloadText = (text: string): ParsedDocument<WorkloadDocument> =>
  parseVersionedText(WorkloadDocument, WORKLOAD_SCHEMA, WORKLOAD_FILE, text);
