import { FormatError, UnsupportedVersionError } from "./errors";

/**
 * The version chain, and the refusal that comes before it.
 *
 * Files in this format live in repositories that outlive the build that wrote
 * them, so `docs/FORMAT.md` §8's four rules are the ones that keep an old file
 * readable and a new one from being read wrongly. Three of them are here; the
 * fourth — that a migration is never silent — is the `migratedFrom` this
 * returns, which the parser turns into a missing position map (§8.4) and an app
 * can turn into an offer to write the file back.
 *
 * Everything in here runs on the RAW parsed value, before Zod. That is rule 2
 * made structural: an unknown newer version must fail by name rather than as a
 * heap of validation issues about fields this build has never heard of, and the
 * reader will be someone whose colleague upgraded first.
 *
 * The three files version independently (§8.3). A design at `@2` beside a
 * workload at `@1` is ordinary, which is why this is a value per file rather
 * than one number for the format.
 */

export type SchemaKind = "design" | "layout" | "workload";

/** Runs on the raw value, so a migration never sees a type this build declares. */
export type Migration = (document: Record<string, unknown>) => Record<string, unknown>;

export interface VersionedSchema {
  kind: SchemaKind;
  /** The newest version this build reads and writes. */
  latest: number;
  /**
   * Keyed by the version each step migrates FROM, and contiguous up to
   * `latest`. Migrations never disappear (§8.1 rule 1), so this only ever
   * grows — which is what makes `oldestReadable` a subtraction.
   */
  migrations: Readonly<Record<number, Migration>>;
}

export const DESIGN_SCHEMA: VersionedSchema = { kind: "design", latest: 1, migrations: {} };
export const LAYOUT_SCHEMA: VersionedSchema = { kind: "layout", latest: 1, migrations: {} };
export const WORKLOAD_SCHEMA: VersionedSchema = { kind: "workload", latest: 1, migrations: {} };

export const schemaLine = (kind: SchemaKind, version: number): string => `sdc/${kind}@${version}`;

/** The oldest version the shipped chain can carry forward to `latest`. */
export const oldestReadable = (schema: VersionedSchema): number =>
  schema.latest - Object.keys(schema.migrations).length;

export interface MigrationResult {
  value: Record<string, unknown>;
  /** The version the file declared, and absent when that was already current. */
  migratedFrom: number | undefined;
}

const SCHEMA_LINE = /^sdc\/([a-z]+)@(0|[1-9][0-9]*)$/;

const declaredVersion = (schema: VersionedSchema, file: string, value: unknown): number => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new FormatError(file, "", "this file is not a mapping, so it is not a KZKT document");
  }

  const declared = (value as Record<string, unknown>)["schema"];
  if (typeof declared !== "string") {
    throw new FormatError(file, "schema", "missing, so there is no way to know how to read this");
  }

  const match = SCHEMA_LINE.exec(declared);
  const kind = match?.[1];
  const version = match?.[2];
  if (kind === undefined || version === undefined) {
    throw new FormatError(file, "schema", `\`${declared}\` is not a schema identifier`);
  }
  if (kind !== schema.kind) {
    throw new FormatError(
      file,
      "schema",
      `this is a \`${kind}\` document, and a \`${schema.kind}\` was expected here`,
    );
  }

  return Number(version);
};

/**
 * Forward to `latest`, or a refusal naming both versions.
 *
 * The chain is walked one step at a time rather than jumped, so a gap is a
 * refusal that names the missing step rather than a crash — the contiguity a
 * test asserts statically, stated again where it would otherwise be assumed.
 */
export function migrateToLatest(
  schema: VersionedSchema,
  file: string,
  input: unknown,
): MigrationResult {
  const from = declaredVersion(schema, file, input);
  const here = schemaLine(schema.kind, schema.latest);

  if (from > schema.latest) {
    throw new UnsupportedVersionError(
      file,
      schemaLine(schema.kind, from),
      here,
      `this file is \`${schemaLine(schema.kind, from)}\`; this build understands up to \`${here}\`. Upgrade \`kzkt\`.`,
    );
  }

  const oldest = oldestReadable(schema);
  if (from < oldest) {
    throw new FormatError(
      file,
      "schema",
      `this file is \`${schemaLine(schema.kind, from)}\`; this build reads \`${schemaLine(schema.kind, oldest)}\` and newer.`,
    );
  }

  const pending = Array.from({ length: schema.latest - from }, (_, step) => from + step);
  const value = pending.reduce<Record<string, unknown>>(
    (carried, version) => {
      const step = schema.migrations[version];
      if (step === undefined) {
        throw new FormatError(
          file,
          "schema",
          `no migration from \`${schemaLine(schema.kind, version)}\` — the chain in this build has a gap`,
        );
      }
      return step(carried);
    },
    input as Record<string, unknown>,
  );

  // Stamped by the runner rather than by each step, so a migration only ever
  // has to describe what it does to the CONTENT.
  return from === schema.latest
    ? { value, migratedFrom: undefined }
    : { value: { ...value, schema: here }, migratedFrom: from };
}
