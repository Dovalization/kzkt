import { FormatError, UnsupportedVersionError } from "./errors";

/**
 * The version chain, and the refusal that comes before it.
 *
 * Files in this format live in repositories that outlive the build that wrote
 * them, so FORMAT §8's four rules are the ones that keep an old file
 * readable and a new one from being read wrongly. Three of them are here; the
 * fourth — that a migration is never silent — is the `migratedFromSchemaVersion` this
 * returns, which the parser turns into a missing position map (§8.4) and an app
 * can turn into an offer to write the file back.
 *
 * Everything in here runs on the RAW parsed value, before Zod. That is rule 2
 * made structural: an unknown newer version must fail by name rather than as a
 * heap of validation issues about fields this build has never heard of, and the
 * user will be someone whose colleague upgraded first.
 *
 * There is one kind, because there is one file. The layout and the workload
 * versioned independently while they were sidecars (§8.3); merged into the
 * design document they have no version of their own to state, and a shape that
 * can hold several kinds with one member in it is a shape describing a past.
 */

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
  latest: number;
  /**
   * Keyed by the version each step migrates FROM, and contiguous up to
   * `latest`. Migrations never disappear (§8.1 rule 1), so this only ever
   * grows — which is what makes `getOldestReadableVersion` a subtraction.
   */
  migrations: Readonly<Record<number, Migration>>;
  /**
   * What to do about a version below `getOldestReadableVersion`, keyed by that version.
   *
   * **This exists because `@1 → @2` is not a document migration.** `@1` was
   * three files and `@2` is one, and a chain that transforms one parsed value
   * cannot fold in two files it was never handed — so there is no step, and the
   * refusal is correct. What would not be correct is refusing without saying
   * what the file needs, which is the whole reason `FormatError` names a path
   * rather than merely a problem.
   *
   * It should stay a single entry. A version that changes the DOCUMENT gets a
   * migration; this is for the rarer thing that changes the file layout around
   * it.
   */
  unreadable?: Readonly<Record<number, string>> | undefined;
}

export const DESIGN_SCHEMA: VersionedSchema = {
  kind: "design",
  latest: 7,
  migrations: {
    /*
     * `networkMs` on an edge, and nothing else — an optional field, so every
     * `@2` document already IS a valid `@3` one and there is nothing to
     * transform. The step is identity and still has to exist: `getOldestReadableVersion`
     * is a subtraction over this map (§8.1 rule 1), so an addition that skipped
     * it would silently declare `@2` unreadable.
     *
     * An identity step is the ordinary case rather than a curiosity. Rule 0
     * bumps the schema for every addition, and most additions are optional
     * fields; what earns real code here is a field that MOVED or changed
     * meaning, which is rarer than this.
     */
    2: (document) => document,

    /*
     * `autoscale` on a node — an optional field, so identity, and every `@4`
     * document already is a valid `@5` one. See the note on `2` above for why
     * an identity step still has to exist and still has to return its argument.
     */
    4: (document) => document,

    // `@6`: `observed` on a node, the `assumed` source, and `provenance` on the workload.
    // Each is optional, so the step is identity, as `2` is.
    5: (document) => document,

    // `@7`: a circuit breaker may leave out `errorThreshold` and `openMs`. Every `@6`
    // document already is a valid `@7` one, so the step is identity, as `2` is.
    6: (document) => document,

    /*
     * **The first step since `@1 → @2` that actually moves something**, and it
     * is a registry rename reaching into the document format — which is worth
     * naming, because the format does not otherwise enumerate param keys (§5.3
     * calls them registry references).
     *
     * `serviceTimeMs` on a node meant the p50 and said nothing about which
     * quantile it was, which is exactly the confusion that let a stated median
     * silently invent a tail. It is `serviceTimeP50Ms` now, beside a
     * `serviceTimeP99Ms` that did not exist. A key nothing resolves is not
     * inert — `assertDesignIntegrity` reports it, and the solver reads the
     * component's default instead — so the rename has to reach old files rather
     * than merely stop being written.
     *
     * `provenance` is keyed by the same names and moves with it. Missing that
     * would strand a `measured` claim on a param that no longer exists, which
     * is the one thing worse than losing the claim: it would report a
     * measurement for a number the registry supplied.
     */
    3: (document) => {
      const nodes = document["nodes"];
      if (typeof nodes !== "object" || nodes === null) return document;

      const before = Object.entries(nodes as Record<string, unknown>);
      const after = before.map(([id, node]) => [id, renameServiceTimeKey(node)] as const);

      // The contract on `Migration`, honoured rather than assumed: a design
      // that never stated a service time is untouched by this, so it returns
      // its argument and keeps its positions.
      return after.every(([, node], index) => node === before[index]?.[1])
        ? document
        : { ...document, nodes: Object.fromEntries(after) };
    },
  },
  unreadable: {
    1: "`@1` was three files — `design.yaml`, `layout.yaml` and `workload.yaml`. `@2` is one: move the layout under `layout:` and the workload under `workload:`, dropping both `schema:` lines.",
  },
};

/**
 * `serviceTimeMs` becomes `serviceTimeP50Ms`, under `params` and `provenance`.
 *
 * Runs on the raw value, so everything here is a guard rather than a type: a
 * migration sees whatever was in the file, including shapes this build would
 * reject two steps later. Anything that is not the mapping this expects is
 * returned untouched and left to Zod, which reports it properly.
 */
const renameServiceTimeKey = (node: unknown): unknown => {
  if (typeof node !== "object" || node === null || Array.isArray(node)) return node;

  const withRenamedField = (section: unknown): unknown => {
    if (typeof section !== "object" || section === null || Array.isArray(section)) return section;
    const entries = Object.entries(section as Record<string, unknown>);
    if (!entries.some(([key]) => key === "serviceTimeMs")) return section;

    return Object.fromEntries(
      entries.map(([key, value]) => [key === "serviceTimeMs" ? "serviceTimeP50Ms" : key, value]),
    );
  };

  const before = node as Record<string, unknown>;
  const params = withRenamedField(before["params"]);
  const provenance = withRenamedField(before["provenance"]);
  if (params === before["params"] && provenance === before["provenance"]) return node;

  return {
    ...before,
    ...(params === undefined ? {} : { params }),
    ...(provenance === undefined ? {} : { provenance }),
  };
};

export const buildSchemaLine = (kind: SchemaKind, version: number): string =>
  `sdc/${kind}@${version}`;

/** The oldest version the shipped chain can carry forward to `latest`. */
export const getOldestReadableVersion = (schema: VersionedSchema): number =>
  schema.latest - Object.keys(schema.migrations).length;

export interface MigrationResult {
  value: Record<string, unknown>;
  /** The version the file declared, and absent when that was already current. */
  migratedFromSchemaVersion: number | undefined;
}

const SCHEMA_LINE = /^(?:sdc\/([a-z]+)|kzkt\/(component|rule|scenario))@(0|[1-9][0-9]*)$/;

const requireDeclaredVersion = (schema: VersionedSchema, value: unknown): number => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new FormatError("", "this file is not a mapping, so it is not a KZKT document");
  }

  const declared = (value as Record<string, unknown>)["schema"];
  if (typeof declared !== "string") {
    throw new FormatError("schema", "missing, so there is no way to know how to read this");
  }

  const match = SCHEMA_LINE.exec(declared);
  const kind = match?.[1] ?? match?.[2];
  const version = match?.[3];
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
 * Forward to `latest`, or a refusal naming both versions.
 *
 * The chain is walked one step at a time rather than jumped, so a gap is a
 * refusal that names the missing step rather than a crash — the contiguity a
 * test asserts statically, stated again where it would otherwise be assumed.
 */
export function migrateToLatest(schema: VersionedSchema, input: unknown): MigrationResult {
  const from = requireDeclaredVersion(schema, input);
  const here = buildSchemaLine(schema.kind, schema.latest);

  if (from > schema.latest) {
    throw new UnsupportedVersionError(
      buildSchemaLine(schema.kind, from),
      here,
      `this file is \`${buildSchemaLine(schema.kind, from)}\`; this build understands up to \`${here}\`. Upgrade \`kzkt\`.`,
    );
  }

  const oldest = getOldestReadableVersion(schema);
  if (from < oldest) {
    const remedy = schema.unreadable?.[from];
    throw new FormatError(
      "schema",
      `this file is \`${buildSchemaLine(schema.kind, from)}\`; this build reads \`${buildSchemaLine(schema.kind, oldest)}\` and newer.${remedy === undefined ? "" : ` ${remedy}`}`,
    );
  }

  const pending = Array.from({ length: schema.latest - from }, (_, step) => from + step);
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

  /*
   * **A migration that moved nothing is not a migration**, and saying so is
   * what keeps §8.1 rule 0 from costing something it never meant to.
   *
   * The schema bumps for every addition, and most additions are an optional
   * field — so the common step is identity, and a file written before it is
   * still exactly the file it was. Reporting that as migrated would be false
   * twice over: §8.4 drops the position map for a migrated document, so every
   * existing file in the world would lose its `kzkt check` annotations the day
   * an unrelated field was added; and §8.2 says a document declares the lowest
   * version expressing its content, so a file with none of the new field is
   * RIGHT to keep saying what it says, and an offer to rewrite it would be an
   * offer to make it less readable to somebody else.
   *
   * Reference identity is the test because a step that transforms builds a new
   * object and one that does not returns its argument. Conservative in the
   * direction that matters: a rebuilt-but-identical value loses positions,
   * which is a lost annotation rather than a wrong one.
   *
   * The stamp is the runner's rather than each step's, so a migration only ever
   * has to describe what it does to the CONTENT.
   */
  const hasMoved = value !== input;
  return from === schema.latest || !hasMoved
    ? { value, migratedFromSchemaVersion: undefined }
    : { value: { ...value, schema: here }, migratedFromSchemaVersion: from };
}
