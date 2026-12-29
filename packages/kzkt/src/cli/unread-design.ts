import { claimsToBeADesign } from "kzkt/design/format/discover";
import {
  buildSchemaLine,
  DESIGN_SCHEMA,
  getOldestReadableVersion,
} from "kzkt/design/format/migrate";

import { readRelease } from "./stricter";

/** A file that looks like a design, and that kzkt does not take as one. */
export interface UnreadDesign {
  path: string;
  /** The line of its `schema` key, where it has one. */
  line: number | undefined;
  reason: string;
}

/** A `schema` key at any indent. No two parts of it can take the same space, so it stays linear. */
const SCHEMA_KEY = /^[ \t]*schema:(.*)$/;
const OUR_NAME = /^(?:kzkt|sdc)\b/;
const DESIGN_LINE = /^(?:kzkt|sdc)\/design@[1-9][0-9]*$/;
const TOP_LEVEL_NODES = /^nodes:/m;

/** The value of a `schema` key that names kzkt or sdc, as the line of a lost design does. */
const readOurSchemaValue = (line: string): string | undefined => {
  const rest = SCHEMA_KEY.exec(line)?.[1];
  const [beforeComment = ""] = (rest ?? "").split("#");
  const value = beforeComment.trim().replace(/^["']|["']$/g, "");
  return OUR_NAME.test(value) ? value : undefined;
};

const describeReason = (written: string | undefined): string => {
  if (written === undefined) {
    const expected = buildSchemaLine(DESIGN_SCHEMA.kind, getOldestReadableVersion(DESIGN_SCHEMA));
    return `it has no \`schema: ${expected}\` line`;
  }
  if (DESIGN_LINE.test(written)) {
    return "its `schema:` line is indented, or is not in the first document";
  }
  return `its \`schema:\` line says ${written}`;
};

/**
 * Nothing for a design, and nothing for the file of another tool that only has the name. A file
 * with a top-level `nodes` key, or with a `schema` line that names kzkt, looks like a design.
 */
export const findUnreadDesign = (path: string, text: string): UnreadDesign | undefined => {
  if (claimsToBeADesign(text)) return undefined;

  const values = text.split(/\r?\n/).map(readOurSchemaValue);
  const index = values.findIndex((value) => value !== undefined);
  const written = values[index];
  if (written === undefined && !TOP_LEVEL_NODES.test(text)) return undefined;

  return {
    path,
    line: written === undefined ? undefined : index + 1,
    reason: describeReason(written),
  };
};

export const formatUnreadDesign = ({ path, reason }: UnreadDesign): string =>
  `${path} was not read: ${reason}.`;

/** The first version whose `check` can fail for a file that is not read. Until then it is a note. */
export const UNREAD_BLOCKS_FROM = "0.6.0";

export const isUnreadFailing = (engineVersion: string): boolean => {
  const running = readRelease(engineVersion);
  const from = readRelease(UNREAD_BLOCKS_FROM);
  if (running === undefined || from === undefined) return false;
  return running.major === from.major ? running.minor >= from.minor : running.major > from.major;
};

export const formatUnreadInCheck = (file: UnreadDesign, engineVersion: string): string =>
  isUnreadFailing(engineVersion)
    ? formatUnreadDesign(file)
    : `${formatUnreadDesign(file)} This can fail the check from kzkt ${UNREAD_BLOCKS_FROM}.`;
