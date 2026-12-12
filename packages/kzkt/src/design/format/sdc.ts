import { FormatError } from "./errors";
import { readSdcNames } from "./sdc-renames";

import type { MigrationResult } from "./migrate";

/**
 * A design file of the line before `kzkt/design@1`, read as a `kzkt/design@1` document.
 *
 * The old line ran from `sdc/design@1` to `@7`. This module carries `@2` to `@7` across: the old
 * chain's one step that moves something, then the rename table, then the `ownership` tag into
 * `owners` (ADR-048). `kzkt fmt` writes the result back, so this is how a file converts (FORMAT
 * §8.3). It goes when the old line stops being read, and nothing else reads it.
 */

/** A group that the conversion gave owners, because its file said only that it was a team. */
export interface OwnersFilledNote {
  kind: "owners-filled";
  groupId: string;
  groupLabel: string;
  owner: string;
}

export interface SdcConversion extends MigrationResult {
  notes: OwnersFilledNote[];
}

const SDC_LINE = /^sdc\/([a-z]+)@(0|[1-9][0-9]*)$/;

const OLDEST_SDC_VERSION = 2;
const NEWEST_SDC_VERSION = 7;

const THREE_FILES =
  "`sdc/design@1` was three files — `design.yaml`, `layout.yaml` and `workload.yaml`. Move the layout under `layout:` and the workload under `workload:`, drop both `schema:` lines, and declare `sdc/design@2`.";

type PlainObject = Record<string, unknown>;

const isPlainObject = (value: unknown): value is PlainObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether the file declares a line of the old prefix, of any kind. */
export const isSdcDocument = (value: unknown): value is PlainObject =>
  isPlainObject(value) && typeof value["schema"] === "string" && value["schema"].startsWith("sdc/");

const requireSdcDesignVersion = (declared: string): number => {
  const match = SDC_LINE.exec(declared);
  const kind = match?.[1];
  const version = match?.[2];
  if (kind === undefined || version === undefined) {
    throw new FormatError("schema", `\`${declared}\` is not a schema identifier`);
  }
  if (kind !== "design") {
    throw new FormatError(
      "schema",
      `this is a \`${kind}\` document, and a \`design\` was expected here`,
    );
  }

  const number = Number(version);
  if (number === 1) {
    throw new FormatError("schema", `this file is \`sdc/design@1\`. ${THREE_FILES}`);
  }
  if (number < OLDEST_SDC_VERSION || number > NEWEST_SDC_VERSION) {
    throw new FormatError(
      "schema",
      `this file is \`${declared}\`; this build reads \`kzkt/design@1\`, and converts \`sdc/design@2\` to \`@7\``,
    );
  }
  return number;
};

/** `serviceTimeMs` became `serviceTimeP50Ms` at `sdc/design@4`, under `params` and `provenance`. */
const renameServiceTimeKey = (node: unknown): unknown => {
  if (!isPlainObject(node)) return node;

  const withRenamedField = (section: unknown): unknown => {
    if (!isPlainObject(section) || !("serviceTimeMs" in section)) return section;
    return Object.fromEntries(
      Object.entries(section).map(([key, value]) => [
        key === "serviceTimeMs" ? "serviceTimeP50Ms" : key,
        value,
      ]),
    );
  };

  const params = withRenamedField(node["params"]);
  const provenance = withRenamedField(node["provenance"]);
  return {
    ...node,
    ...(params === undefined ? {} : { params }),
    ...(provenance === undefined ? {} : { provenance }),
  };
};

const renameServiceTimeKeys = (document: PlainObject): PlainObject => {
  const nodes = document["nodes"];
  if (!isPlainObject(nodes)) return document;
  const renamed = Object.entries(nodes).map(([id, node]) => [id, renameServiceTimeKey(node)]);
  return { ...document, nodes: Object.fromEntries(renamed) };
};

/**
 * The tag `ownership` said that a group was a team, and not which team. The group's label is
 * taken as the owner, or its id when the label is blank, and each group filled gets a note, so
 * that a person can correct the owner (ADR-048).
 *
 * `owners` is unknown on a group of the old line, so a file that holds it loses it, as each key
 * that a version does not know (FORMAT §4.6). The tag then decides alone.
 */
const moveOwnershipTags = (
  document: PlainObject,
): { value: PlainObject; notes: OwnersFilledNote[] } => {
  const groups = document["groups"];
  if (!isPlainObject(groups)) return { value: document, notes: [] };

  const notes: OwnersFilledNote[] = [];
  const moved = Object.entries(groups).map(([groupId, group]) => {
    if (!isPlainObject(group)) return [groupId, group];

    const { owners: _unknownAtTheOldLine, ...known } = group;
    const tags = Array.isArray(known["tags"]) ? (known["tags"] as unknown[]) : [];
    if (!tags.includes("ownership")) return [groupId, known];

    const groupLabel = typeof known["label"] === "string" ? known["label"].trim() : "";
    const owner = groupLabel === "" ? groupId : groupLabel;
    notes.push({ kind: "owners-filled", groupId, groupLabel, owner });
    const remainingTags = tags.filter((tag) => tag !== "ownership");
    return [groupId, { ...known, tags: remainingTags, owners: [owner] }];
  });

  return { value: { ...document, groups: Object.fromEntries(moved) }, notes };
};

/** An `sdc/design@2`–`@7` document, as a `kzkt/design@1` one, or a refusal that names the line. */
export const fromSdcDesign = (input: PlainObject): SdcConversion => {
  const declared = String(input["schema"]);
  const fromSchemaVersion = requireSdcDesignVersion(declared);

  const withServiceTimes = fromSchemaVersion <= 3 ? renameServiceTimeKeys(input) : input;
  const renamed = readSdcNames(withServiceTimes) as PlainObject;
  const { value, notes } = moveOwnershipTags(renamed);

  return {
    value: { ...value, schema: "kzkt/design@1" },
    migratedFromSchemaVersion: fromSchemaVersion,
    migratedFromSchemaLine: declared,
    notes,
  };
};

/** The sentence a person reads for a group that the conversion filled. */
export const describeOwnersFilled = (note: OwnersFilledNote): string =>
  `Group "${note.groupLabel === "" ? note.groupId : note.groupLabel}" (${note.groupId}) had the tag \`ownership\`. Its owners are now "${note.owner}". Change them in the inspector if that is not the team.`;
