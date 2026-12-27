import { isMap, isScalar, parseDocument } from "yaml";
import { z } from "zod";

/**
 * What somebody wrote in a file and nothing reads: a key that the format does not have, or a node that
 * the design does not have. The file is valid, so a slip is named and refuses nothing (FORMAT §4.6).
 */
export interface FileSlip {
  kind: "unread-key" | "unknown-entry" | "unknown-place" | "refused-entry";
  /** Where it is, key by key. An id can have a dot in it, so one string cannot say it. */
  keyPath: readonly string[];
  /** The key, or the id of the node, as it is in the file. */
  written: string;
  /** What the key holds, or the id again. */
  value: unknown;
  /** The one name that is near enough, and that exists there. */
  nearestName: string | undefined;
  /** Whether `nearestName` in its place gives a valid file, and takes the place of nothing. */
  isRepairable: boolean;
}

const MINIMUM_PREFIX_LENGTH = 4;

/** Case, separators and a plural carry no meaning in a slip. */
const toComparable = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[-_ .]/g, "")
    .replace(/ies$/, "y")
    .replace(/s$/, "");

/** How many letters to change, add or take out, from one name to the other. */
const countEdits = (left: string, right: string): number => {
  const lastRow = [...left].reduce<number[]>(
    (previous, leftLetter, leftIndex) =>
      [...right].reduce<number[]>(
        (row, rightLetter, rightIndex) => [
          ...row,
          Math.min(
            (row[rightIndex] ?? 0) + 1,
            (previous[rightIndex + 1] ?? 0) + 1,
            (previous[rightIndex] ?? 0) + (leftLetter === rightLetter ? 0 : 1),
          ),
        ],
        [leftIndex + 1],
      ),
    Array.from({ length: right.length + 1 }, (_, index) => index),
  );
  return lastRow.at(-1) ?? 0;
};

/** `undefined` for a name that is another one, and a lower number for a nearer one. */
const countDistance = (written: string, candidate: string): number | undefined => {
  // A p95 is not a p99, and `api-1` is not `api-2`: another number is never a slip of the hand.
  if (written.replace(/\D/g, "") !== candidate.replace(/\D/g, "")) return undefined;

  const [left, right] = [toComparable(written), toComparable(candidate)];
  if (left === right) return 0;
  const isPrefix = left.startsWith(right) || right.startsWith(left);
  if (isPrefix && Math.min(left.length, right.length) >= MINIMUM_PREFIX_LENGTH) return 1;
  const editCount = countEdits(left, right);
  return editCount <= 2 && editCount * 3 <= left.length ? editCount + 1 : undefined;
};

/** The one nearest name. Two names that are equally near are a guess, so there is none. */
export const findNearestName = (
  written: string,
  candidates: readonly string[],
): string | undefined => {
  const near = candidates
    .map((name) => ({ name, distance: countDistance(written, name) }))
    .filter((each): each is { name: string; distance: number } => each.distance !== undefined)
    .sort((left, right) => left.distance - right.distance);
  const [first, second] = near;
  return first === undefined || first.distance === second?.distance ? undefined : first.name;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const withoutWrappers = (schema: z.core.$ZodType): z.core.$ZodType =>
  schema instanceof z.ZodOptional ? withoutWrappers(schema.unwrap()) : schema;

const findUnreadKeysIn = (
  schema: z.core.$ZodType,
  value: unknown,
  keyPath: readonly string[],
): FileSlip[] => {
  const shape = withoutWrappers(schema);
  if (!isRecord(value)) return [];

  if (shape instanceof z.ZodUnion) {
    const option = shape.options.find((each) => z.safeParse(each, value).success);
    return option === undefined ? [] : findUnreadKeysIn(option, value, keyPath);
  }
  if (shape instanceof z.ZodRecord) {
    return Object.entries(value).flatMap(([key, each]) =>
      findUnreadKeysIn(shape.valueType, each, [...keyPath, key]),
    );
  }
  if (!(shape instanceof z.ZodObject)) return [];

  const fields: Readonly<Record<string, z.core.$ZodType>> = shape.shape;
  // An open section, such as `layout`, keeps every key.
  const isOpen = shape.def.catchall !== undefined;
  return Object.entries(value).flatMap(([key, each]): FileSlip[] => {
    const field = Object.hasOwn(fields, key) ? fields[key] : undefined;
    if (field !== undefined) return findUnreadKeysIn(field, each, [...keyPath, key]);
    if (isOpen) return [];

    const nearestName = findNearestName(key, Object.keys(fields));
    const nearest = nearestName === undefined ? undefined : fields[nearestName];
    const isFree = nearestName !== undefined && value[nearestName] === undefined;
    const isValidThere = nearest !== undefined && z.safeParse(nearest, each).success;
    return [
      {
        kind: "unread-key",
        keyPath: [...keyPath, key],
        written: key,
        value: each,
        nearestName,
        isRepairable: isFree && isValidThere,
      },
    ];
  });
};

/** Each key that parsing drops. `value` is what the file says, and it fits `schema`. */
export const findUnreadKeys = (schema: z.core.$ZodType, value: unknown): FileSlip[] =>
  findUnreadKeysIn(schema, value, []);

interface WithEntries {
  nodes: Readonly<Record<string, unknown>>;
  workload?: { requestClasses: Readonly<Record<string, { entryNodeId: string }>> } | undefined;
}

/** Each request class that enters at a node which the design does not have. */
export const findUnknownEntries = ({ nodes, workload }: WithEntries): FileSlip[] =>
  Object.entries(workload?.requestClasses ?? {})
    .filter(([, { entryNodeId }]) => !Object.hasOwn(nodes, entryNodeId))
    .map(([id, { entryNodeId }]) => {
      const nearestName = findNearestName(entryNodeId, Object.keys(nodes));
      return {
        kind: "unknown-entry",
        keyPath: ["workload", "requestClasses", id, "entryNodeId"],
        written: entryNodeId,
        value: entryNodeId,
        nearestName,
        isRepairable: nearestName !== undefined,
      };
    });

interface WithPlaces {
  nodes: Readonly<Record<string, unknown>>;
  edges: Readonly<Record<string, unknown>>;
  ignore?: readonly (string | { rule: string; at?: string | undefined })[] | undefined;
}

/** The keys of an entry of `ignore` besides the two that it takes. */
export const listRefusedKeys = (entry: object): string[] =>
  Object.keys(entry).filter((key) => key !== "rule" && key !== "at");

/** Each entry of `ignore` with another key. It switches nothing off. */
export const findRefusedEntries = ({ ignore = [] }: Pick<WithPlaces, "ignore">): FileSlip[] =>
  ignore.flatMap((entry, index): FileSlip[] => {
    if (typeof entry === "string") return [];
    const refused = listRefusedKeys(entry);
    if (refused.length === 0) return [];
    return [
      {
        kind: "refused-entry",
        keyPath: ["ignore", index.toString()],
        written: refused.join(", "),
        value: entry,
        nearestName: undefined,
        isRepairable: false,
      },
    ];
  });

/** Each entry of `ignore` that names a node or an edge which the design does not have. */
export const findUnknownPlaces = ({ nodes, edges, ignore = [] }: WithPlaces): FileSlip[] =>
  ignore.flatMap((entry, index): FileSlip[] => {
    if (typeof entry === "string" || entry.at === undefined) return [];
    if (listRefusedKeys(entry).length > 0) return [];
    const { at } = entry;
    if (Object.hasOwn(nodes, at) || Object.hasOwn(edges, at)) return [];
    return [
      {
        kind: "unknown-place",
        keyPath: ["ignore", index.toString(), "at"],
        written: at,
        value: at,
        nearestName: undefined,
        isRepairable: false,
      },
    ];
  });

/** What each kind of slip is, for Issues, the command line and `kzkt explain`. */
export const SLIP_TEXTS: Record<
  FileSlip["kind"],
  { title: string; meaning: string; howToFix: string }
> = {
  "unread-key": {
    title: "A key that has no effect",
    meaning: "The format does not have this key, so nothing reads its value.",
    howToFix: "Change the key to the name that the format has, or remove it.",
  },
  "unknown-entry": {
    title: "An entry that is not in the design",
    meaning: "A request class enters at a node that the design does not have.",
    howToFix: "Choose a node of the design where the request class enters, or remove the class.",
  },
  "refused-entry": {
    title: "An ignore entry that switches nothing off",
    meaning: "The entry has a key besides rule and at, so none of it takes effect.",
    howToFix: "Write only rule and at in the entry, or remove it.",
  },
  "unknown-place": {
    title: "An ignored place that is not in the design",
    meaning: "An entry of ignore names a node or an edge that the design does not have.",
    howToFix: "Name a node or an edge of the design in the entry, or remove the entry.",
  },
};

/** One slip in a sentence or two, for the command line and for the app. */
export const describeSlip = ({ kind, written, nearestName }: FileSlip): string => {
  const PROBLEMS: Record<FileSlip["kind"], string> = {
    "unread-key": `\`${written}\` has no effect.`,
    "unknown-entry": `This request class enters at \`${written}\`, which is not in the design.`,
    "unknown-place": `\`ignore\` names \`${written}\`, which is not in the design.`,
    "refused-entry": `An entry of \`ignore\` has \`${written}\`, so it switches nothing off.`,
  };
  const problem = PROBLEMS[kind];
  return nearestName === undefined ? problem : `${problem} Did you mean \`${nearestName}\`?`;
};

/**
 * The file with the value of a slip under the nearest name. For a design that went on after the file
 * was read, where the slip is not in the text any more. `undefined` where its place is gone, or taken.
 */
export const withSlipValue = (
  text: string,
  { kind, keyPath, nearestName, value }: FileSlip,
): string | undefined => {
  if (nearestName === undefined) return undefined;
  const document = parseDocument(text);
  const elementPath = keyPath.slice(0, Math.min(keyPath.length - 1, 2));
  if (!document.hasIn(elementPath)) return undefined;

  const holderPath = keyPath.slice(0, -1);
  if (!isMap(document.getIn(holderPath, true))) return undefined;

  if (kind === "unknown-entry") {
    document.setIn(keyPath, nearestName);
    return document.toString({ lineWidth: 0 });
  }
  const namedPath = [...keyPath.slice(0, -1), nearestName];
  if (document.hasIn(namedPath)) return undefined;
  document.setIn(namedPath, document.createNode(value));
  return document.toString({ lineWidth: 0 });
};

const findEntry = (node: unknown, name: string) =>
  isMap(node)
    ? node.items.find(({ key }) => isScalar(key) && String(key.value) === name)
    : undefined;

/** The file with the nearest name in place of the slip, and every other character as it was. */
export const withNearestName = (text: string, { kind, keyPath, nearestName }: FileSlip): string => {
  if (nearestName === undefined) return text;
  const document = parseDocument(text);
  const holder = keyPath
    .slice(0, -1)
    .reduce<unknown>((node, key) => findEntry(node, key)?.value, document.contents);
  const entry = findEntry(holder, keyPath.at(-1) ?? "");
  const word = kind === "unread-key" ? entry?.key : entry?.value;
  const [start, end] = isScalar(word) ? (word.range ?? []) : [];
  if (start === undefined || end === undefined) return text;
  return text.slice(0, start) + nearestName + text.slice(end);
};
