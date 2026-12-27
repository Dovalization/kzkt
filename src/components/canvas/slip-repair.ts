import { toCanonicalJson } from "kzkt/design/canonical-form";
import { toChangeset } from "kzkt/design/changeset";
import { applyCommands } from "kzkt/design/commands";
import { getEdgeDisplayName, getNodeDisplayName } from "kzkt/design/display-name";
import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { withSlipValue } from "kzkt/design/format/slips";
import { tryParseDesignText } from "kzkt/design/format/text";

import { plural } from "@/shared/lib/format";

import { buildDesignFile } from "./design-file";
import { components } from "./registry";

import type { DesignStore, DesignStoreState } from "@/design/store";
import type { FileSlip } from "kzkt/design/format/slips";
import type { Command } from "kzkt/design/history";
import type { WorkloadInput } from "kzkt/simulation/workload";

type Board = Pick<DesignStoreState, "design" | "workload">;

interface SlipRepair {
  commands: readonly Command[];
  workload: WorkloadInput;
}

/** What is wrong and where, in the names that the board has. */
export const getSlipPlace = ({ keyPath }: FileSlip, { design, workload }: Board): string => {
  const [section, id = "", ...inner] = keyPath;
  if (section === "ignore") return "ignore";
  const formatPlace = (name: string, rest: readonly string[]) =>
    [name, ...rest.slice(0, -1)].join(" › ");

  if (section === "nodes" && design.nodes.some((node) => node.id === id)) {
    return formatPlace(getNodeDisplayName(id, design, components), inner);
  }
  if (section === "edges" && design.edges.some((edge) => edge.id === id)) {
    return formatPlace(getEdgeDisplayName(id, design, components, workload.requestClasses), inner);
  }
  const [classId, ...ofClass] = inner;
  const requestClass = workload.requestClasses.find((each) => each.id === classId);
  if (id === "requestClasses" && requestClass !== undefined) {
    return formatPlace(requestClass.label, ofClass);
  }
  return keyPath.length === 1 ? "The design" : keyPath.slice(0, -1).join(" › ");
};

/**
 * The edits that put the value of a slip under the nearest name, or `undefined` where that is not
 * possible: the value does not fit there, somebody set it since, or edits cannot say all of it.
 */
export const buildSlipRepair = (slip: FileSlip, board: Board): SlipRepair | undefined => {
  if (!slip.isRepairable) return undefined;
  const text = withSlipValue(buildDesignFile(board.design, board.workload), slip);
  const repaired = text === undefined ? undefined : tryParseDesignText(text);
  if (repaired?.kind !== "parsed") return undefined;

  const workload = toWorkload(repaired.document) ?? board.workload;
  const wanted = fromDesignDocument(repaired.document);
  const edits = toChangeset(board.design, wanted);
  const commands = edits.map(({ command }) => command);
  const { design } = applyCommands(board.design, commands);
  const isWhole = buildDesignFile(design, workload) === buildDesignFile(wanted, workload);
  return isWhole ? { commands, workload } : undefined;
};

/** False where the design changed since the slip was found, and the value fits it no more. */
export const setNearestNameOn = (store: DesignStore, slip: FileSlip): boolean => {
  const repair = buildSlipRepair(slip, store.getState());
  if (repair === undefined) return false;

  const label = `read ${slip.written} as ${slip.nearestName ?? ""}`;
  if (repair.commands.length > 0) {
    store.getState().dispatch({ op: "batch", label, commands: [...repair.commands] }, label);
  }
  if (toCanonicalJson(repair.workload) !== toCanonicalJson(store.getState().workload)) {
    store.getState().setWorkload(repair.workload);
  }
  return true;
};

/** Makes a request class enter at a node of the design. */
export const setEntryOn = (store: DesignStore, slip: FileSlip, entryNodeId: string): void => {
  const { workload, setWorkload } = store.getState();
  const [, , classId] = slip.keyPath;
  setWorkload({
    ...workload,
    requestClasses: workload.requestClasses.map((each) =>
      each.id === classId ? { ...each, entryNodeId } : each,
    ),
  });
};

export const isSameBoard = (board: Board, other: Board): boolean =>
  board.design === other.design && board.workload === other.workload;

/**
 * Whether a line still has something to say: the file still holds it, or the board can still take its
 * value. The next change of the design writes the file again, and a line that nothing reads goes.
 */
export const isSlipOpen = (slip: FileSlip, board: Board, boardAsRead: Board): boolean => {
  // The entry stays in the file, so the line has something to say while the design holds it.
  if (slip.kind === "unknown-place") {
    return board.design.ignore?.some(({ at }) => at === slip.written) ?? false;
  }
  if (slip.kind === "unknown-entry") {
    const [, , classId] = slip.keyPath;
    return board.workload.requestClasses.some(
      (each) => each.id === classId && each.entryNodeId === slip.written,
    );
  }
  return isSameBoard(board, boardAsRead) || buildSlipRepair(slip, board) !== undefined;
};

/** Whether the next change of the design takes what was written out of the file. */
export const isDroppedOnSave = ({ kind }: FileSlip): boolean =>
  kind === "unread-key" || kind === "refused-entry";

/** The line as the file has it, in short. */
export const formatSlipLine = ({ kind, keyPath, value }: FileSlip): string => {
  if (kind === "refused-entry") {
    return Object.entries(value as object)
      .map(([key, written]) => `${key}: ${String(written)}`)
      .join(", ");
  }
  if (keyPath[0] === "ignore") return `at: ${String(value)}`;
  const isLong = typeof value === "object" && value !== null;
  return `${keyPath.at(-1) ?? ""}: ${isLong ? "…" : String(value)}`;
};

interface SlipMessage {
  title: string;
  description: string;
  /** The one press, where there is one slip and one name that fits. */
  repairLabel: string | undefined;
}

/** An id that a person typed is short. One that the app made says nothing, so its start is enough. */
const toShortId = (id: string): string => (id.length > 24 ? `${id.slice(0, 8)}…` : id);

const LINE_GOES = "Your next change removes it from the file.";
const LINE_WENT = "A change to the design removed it from the file.";

/** The nearest name, as the question that a message asks. */
const askAbout = (nearestName: string | undefined): string =>
  nearestName === undefined ? "" : ` Did you mean ${nearestName}?`;

const buildOneSlipMessage = (slip: FileSlip, board: Board): SlipMessage => {
  const { kind, written, nearestName } = slip;
  const place = getSlipPlace(slip, board);
  const canRepair = buildSlipRepair(slip, board) !== undefined;

  if (kind === "unknown-entry") {
    const nodeName =
      nearestName === undefined
        ? undefined
        : getNodeDisplayName(nearestName, board.design, components);
    const question = nodeName === undefined ? "" : ` Did you mean ${nodeName}?`;
    return {
      title: `${place} has no entry point`,
      description: `The design has no node ${toShortId(written)}.${question}`,
      repairLabel: canRepair && nodeName !== undefined ? `Use ${nodeName}` : undefined,
    };
  }
  if (kind === "refused-entry") {
    return {
      title: "An ignore entry switches nothing off",
      description: `It has ${written}, and an entry takes rule and at. ${LINE_GOES}`,
      repairLabel: undefined,
    };
  }
  if (kind === "unknown-place") {
    return {
      title: "An ignored place is not in the design",
      description: `ignore names ${toShortId(written)}, which is no node and no edge of this design.`,
      repairLabel: undefined,
    };
  }
  return {
    title: `“${written}” has no effect`,
    description: `It is in the file, at ${place}.${askAbout(nearestName)} ${LINE_GOES}`,
    repairLabel: canRepair ? `Use ${nearestName ?? ""}` : undefined,
  };
};

/** One slip in the words of its message, for its row in Issues. */
export const buildSlipRow = buildOneSlipMessage;

/** The row of a key that a change of the design took out of the file, where the board can take it. */
export const buildRemovedKeyRow = (slip: FileSlip, board: Board): SlipMessage => {
  const where = `It was in the file, at ${getSlipPlace(slip, board)}.`;
  const description = `${where}${askAbout(slip.nearestName)} ${LINE_WENT}`;
  return { ...buildOneSlipMessage(slip, board), description };
};

export const buildSlipMessage = (slips: readonly FileSlip[], board: Board): SlipMessage => {
  const [first, ...others] = slips;
  if (first !== undefined && others.length === 0) return buildOneSlipMessage(first, board);

  const unreadCount = slips.filter(isDroppedOnSave).length;
  const isOnlyEntries = slips.every(({ kind }) => kind === "unknown-entry");
  const unread = isOnlyEntries
    ? "Requests enter at nodes that are not in the design."
    : "Lines of it name nodes that are not in the design.";
  return {
    title: "Check the design file",
    description:
      unreadCount === 0
        ? unread
        : `${plural(unreadCount, "line", "lines")} of it ${unreadCount === 1 ? "has" : "have"} no effect. Your next change removes ${unreadCount === 1 ? "it" : "them"}.`,
    repairLabel: undefined,
  };
};
