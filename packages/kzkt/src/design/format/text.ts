import { Document, isPair, isScalar, isSeq, LineCounter, parseDocument, Scalar, visit } from "yaml";

import { assertFiniteNumbers, assertNoSecretKeys } from "./checks";
import { DesignDocument } from "./document";
import { FormatError } from "./errors";
import { DESIGN_SCHEMA, migrateToLatest } from "./migrate";
import { buildPositionsIn } from "./positions";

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
 * Emission is pinned harder than "valid YAML" because FORMAT exists
 * to be implemented twice: two libraries' ideas of when a string needs quotes
 * differ, and the first time they disagree is a design that round-trips
 * through one tool and changes under the other. §4.1 and §4.7 are the rules,
 * and `getScalarStyle` is where they are enforced rather than inherited.
 */

export interface ParsedDocument<T> {
  document: T;
  /**
   * Absent when the document was migrated — FORMAT §8.4.
   *
   * A migration rewrites values, so the positions describe a file that is no
   * longer what was parsed. A line number that is sometimes wrong is worse than
   * none: a user who follows one to the wrong field stops trusting all of
   * them and has no way to tell which kind they are looking at. The two absences
   * are correlated on purpose — this is missing exactly when `migratedFromSchemaVersion` is
   * present, which is how a report knows to annotate at file level and say so.
   */
  positions: PositionMap | undefined;
  /** The version the file declared, when that was not the current one. */
  migratedFromSchemaVersion: number | undefined;
  /** The schema line the file declared, absent exactly when the version is. */
  migratedFromSchemaLine: string | undefined;
}

/** `lineWidth: 0` disables folding, which is a formatting decision a writer must not make. */
const STRINGIFY = { indent: 2, lineWidth: 0 } as const;

/**
 * A plain scalar every conforming reader agrees is a string — FORMAT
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

const getScalarStyle = (value: string): Scalar.Type => {
  if (isBlockSafe(value)) return Scalar.BLOCK_LITERAL;
  return isPlainSafe(value) ? Scalar.PLAIN : Scalar.QUOTE_DOUBLE;
};

/**
 * `-0` becomes `0` here rather than in `document.ts` (§4.5): in memory the two
 * are the same number and `JSON.stringify` already writes both as `0`, so a
 * text writer is the only layer where the distinction is observable at all —
 * and `yaml` does emit `-0` given one.
 */
const applyOutputStyle = (document: Document): void => {
  visit(document, {
    Scalar(_key, node) {
      if (Object.is(node.value, -0)) {
        node.value = 0;
        return;
      }
      if (typeof node.value === "string") node.type = getScalarStyle(node.value);
    },
  });
};

const toYamlText = (value: unknown): string => {
  const document = new Document(value, { aliasDuplicateObjects: false });
  applyOutputStyle(document);
  return document.toString(STRINGIFY);
};

export const toDesignText = (document: DesignDocument): string => toYamlText(document);

/** `nodes.zeta.replicas`, `workload.profiles.peak.request classes[0]` — a `FormatError`'s spelling. */
const formatPath = (requestClasses: readonly PropertyKey[]): string =>
  requestClasses
    .map((requestClass) =>
      typeof requestClass === "number" ? `[${requestClass}]` : `.${String(requestClass)}`,
    )
    .join("")
    .replace(/^\./, "");

/**
 * The first problem, with a count of the rest.
 *
 * One `FormatError` carries one path, and the first problem is the one a user
 * acts on. Reporting every issue at once is what `kzkt check` will want, and it
 * can have a type that carries them when there is a consumer for it — inventing
 * one here would be a shape designed against no caller.
 */
const toFormatError = (error: z.ZodError): FormatError => {
  const [first, ...rest] = error.issues;
  const trailer = rest.length === 0 ? "" : ` (and ${rest.length} more)`;
  return new FormatError(
    formatPath(first?.path ?? []),
    `${first?.message ?? "did not match the schema"}${trailer}`,
  );
};

/**
 * Text → a document of the current version, in the one order that works.
 *
 * Syntax, then the numbers, then the version, then the shape. The version has
 * to come before Zod (§8.1 rule 2), and the non-finite walk has to come before
 * the version, so that the path it names is a path into the file the user is
 * looking at rather than into whatever a migration turned it into.
 *
 * **`parseDesignText` is the API; this is exported so a test can drive the
 * version machinery with a synthetic schema.** That mattered more when every
 * shipped schema was at `@1` with an empty chain and migration was unreachable
 * through the wrapper. It still earns its keep: a synthetic chain can be given
 * a gap, a version far in the future, or three steps, none of which the real
 * one has.
 */
/**
 * Where a duplicate key sits: the path of the mapping that holds it, and the
 * key. The parser's own message gives a line and nothing else, and a person
 * with a long file wants to know which collection to look in.
 */
const findDuplicateKey = (
  document: Document,
  offset: number,
): { collectionPath: string; key: string } | undefined => {
  const found: Array<{ collectionPath: string; key: string }> = [];
  visit(document, {
    Scalar(position, node, ancestors) {
      const [start, end] = node.range ?? [];
      const isKeyWithRange = position === "key" && start !== undefined && end !== undefined;
      if (!isKeyWithRange) return;
      if (offset < start || offset >= Math.max(end, start + 1)) return;
      const beforeMapping = ancestors.slice(1, -2);
      const collectionPath = beforeMapping.reduce<string>((path, ancestor, index) => {
        if (isPair(ancestor) && isScalar(ancestor.key)) {
          return path === "" ? String(ancestor.key.value) : `${path}.${String(ancestor.key.value)}`;
        }
        const next = ancestors[index + 2];
        return isSeq(ancestor) ? `${path}[${ancestor.items.indexOf(next)}]` : path;
      }, "");
      found.push({ collectionPath, key: String(node.value) });
    },
  });
  return found[0];
};

export const parseVersionedText = <T>(
  zodSchema: z.ZodType<T>,
  versioned: VersionedSchema,
  text: string,
): ParsedDocument<T> => {
  const lineCounter = new LineCounter();
  const parsed = parseDocument(text, { lineCounter });

  // Duplicate keys are in here too, which is §4.3's uniqueness rule enforced by
  // the parser's own default rather than by a pass of ours.
  const [failure] = parsed.errors;
  if (failure !== undefined) {
    const duplicate =
      failure.code === "DUPLICATE_KEY" ? findDuplicateKey(parsed, failure.pos[0]) : undefined;
    if (duplicate !== undefined) {
      const line = lineCounter.linePos(failure.pos[0]).line;
      throw new FormatError(
        duplicate.collectionPath,
        `the key "${duplicate.key}" appears twice${
          duplicate.collectionPath === "" ? " at the top level" : ""
        }, at line ${line}`,
      );
    }
    throw new FormatError("", failure.message.split("\n")[0]?.replace(/:$/, "") ?? "");
  }

  const value: unknown = parsed.toJS();
  assertFiniteNumbers(value);

  const migrated = migrateToLatest(versioned, value);

  const result = zodSchema.safeParse(migrated.value);
  if (!result.success) {
    throw toFormatError(result.error);
  }

  return {
    document: result.data,
    positions:
      migrated.migratedFromSchemaVersion === undefined
        ? buildPositionsIn(parsed, lineCounter)
        : undefined,
    migratedFromSchemaVersion: migrated.migratedFromSchemaVersion,
    migratedFromSchemaLine: migrated.migratedFromSchemaLine,
  };
};

/**
 * The secret check runs here rather than inside the shared core, because it is
 * about `nodes[].params` and only a design has those (§4.8). After Zod, so the
 * key it names is a key that survived parsing.
 */
export const parseDesignText = (text: string): ParsedDocument<DesignDocument> => {
  const parsed = parseVersionedText(DesignDocument, DESIGN_SCHEMA, text);
  assertNoSecretKeys(parsed.document.nodes);
  return parsed;
};

/** A design file read for a person, who needs the reason when it does not parse. */
export type DesignTextRead =
  ({ kind: "parsed" } & ParsedDocument<DesignDocument>) | { kind: "unreadable"; reason: string };

/** `parseDesignText`, with a refusal as a value: the format's own message, or a plain sentence. */
export const tryParseDesignText = (text: string): DesignTextRead => {
  try {
    return { kind: "parsed", ...parseDesignText(text) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "The file is not a design file.";
    return { kind: "unreadable", reason };
  }
};
