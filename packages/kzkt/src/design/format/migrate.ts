import { FormatError, UnsupportedVersionError } from "./errors";

export type SchemaKind = "design";

/**
 * Runs on the raw value, so a migration never sees a type this build declares.
 *
 * **A step that moves nothing returns its argument**, and that is a contract
 * rather than a convention: `migrateToLatest` tests the result by REFERENCE to
 * decide whether the file was really migrated, which is what lets an additive
 * version keep its position map. Building an identical new object is not wrong,
 * it just costs the positions — so the test fails in the safe direction.
 */
export type Migration = (document: Record<string, unknown>) => Record<string, unknown>;

export interface VersionedSchema {
  kind: SchemaKind;
  /** The newest version this build reads and writes. */
  latestSchemaVersion: number;
  /**
   * Keyed by the version each step migrates FROM, and contiguous up to
   * `latestSchemaVersion`. Migrations never disappear (§8.1 rule 1), so this only ever
   * grows — which is what makes `getOldestReadableVersion` a subtraction.
   */
  migrations: Readonly<Record<number, Migration>>;
}

/** `kzkt/design@1` is the first version of its line, so the chain has no step yet (FORMAT §8.3). */
export const DESIGN_SCHEMA: VersionedSchema = {
  kind: "design",
  latestSchemaVersion: 1,
  migrations: {},
};

export const buildSchemaLine = (kind: SchemaKind, version: number): string =>
  `kzkt/${kind}@${version}`;

/** The oldest version the shipped chain can carry forward to `latestSchemaVersion`. */
export const getOldestReadableVersion = (schema: VersionedSchema): number =>
  schema.latestSchemaVersion - Object.keys(schema.migrations).length;

export interface MigrationResult {
  value: Record<string, unknown>;
  /** The version the file declared, and absent when that was already current. */
  migratedFromSchemaVersion: number | undefined;
  /** The schema line the file declared, absent exactly when the version is. */
  migratedFromSchemaLine: string | undefined;
}

const SCHEMA_LINE = /^kzkt\/([a-z]+)@([1-9][0-9]*)$/;

const requireDeclaredVersion = (schema: VersionedSchema, value: unknown): number => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new FormatError("", "this file is not a mapping, so it is not a KZKT document");
  }

  const declared = (value as Record<string, unknown>)["schema"];
  if (typeof declared !== "string") {
    throw new FormatError("schema", "missing, so there is no way to know how to read this");
  }

  if (declared.startsWith("sdc/")) {
    throw new FormatError(
      "schema",
      `this file is from before ${buildSchemaLine(schema.kind, 1)}, which this build cannot read`,
    );
  }

  const match = SCHEMA_LINE.exec(declared);
  const kind = match?.[1];
  const version = match?.[2];
  if (kind === undefined || version === undefined) {
    throw new FormatError("schema", `\`${declared}\` is not a schema identifier`);
  }
  if (kind !== schema.kind) {
    throw new FormatError(
      "schema",
      `this is a \`${kind}\` document, and a \`${schema.kind}\` was expected here`,
    );
  }

  return Number(version);
};

/**
 * Forward to `latestSchemaVersion`, or a refusal naming both versions.
 *
 * The chain is walked one step at a time rather than jumped, so a gap is a
 * refusal that names the missing step rather than a crash — the contiguity a
 * test asserts statically, stated again where it would otherwise be assumed.
 */
export function migrateToLatest(schema: VersionedSchema, input: unknown): MigrationResult {
  const from = requireDeclaredVersion(schema, input);
  const here = buildSchemaLine(schema.kind, schema.latestSchemaVersion);

  if (from > schema.latestSchemaVersion) {
    throw new UnsupportedVersionError(
      buildSchemaLine(schema.kind, from),
      here,
      `this file is \`${buildSchemaLine(schema.kind, from)}\`; this build understands up to \`${here}\`. Upgrade \`kzkt\`.`,
    );
  }

  const oldest = getOldestReadableVersion(schema);
  if (from < oldest) {
    throw new FormatError(
      "schema",
      `this file is \`${buildSchemaLine(schema.kind, from)}\`; this build reads \`${buildSchemaLine(schema.kind, oldest)}\` and newer.`,
    );
  }

  const pending = Array.from(
    { length: schema.latestSchemaVersion - from },
    (_, step) => from + step,
  );
  const value = pending.reduce<Record<string, unknown>>(
    (carried, version) => {
      const step = schema.migrations[version];
      if (step === undefined) {
        throw new FormatError(
          "schema",
          `no migration from \`${buildSchemaLine(schema.kind, version)}\` — the chain in this build has a gap`,
        );
      }
      return step(carried);
    },
    input as Record<string, unknown>,
  );

  // A step that transforms builds a new object, and one that moves nothing returns its argument.
  // The stamp is the runner's, so a step only describes what it does to the content.
  const hasMoved = value !== input;
  return from === schema.latestSchemaVersion || !hasMoved
    ? { value, migratedFromSchemaVersion: undefined, migratedFromSchemaLine: undefined }
    : {
        value: { ...value, schema: here },
        migratedFromSchemaVersion: from,
        migratedFromSchemaLine: buildSchemaLine(schema.kind, from),
      };
}
