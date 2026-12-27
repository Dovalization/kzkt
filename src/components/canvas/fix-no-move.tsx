import { formatErrorRate, formatErrorRateOf } from "kzkt/simulation/figure-format";

import { toLinkedSubject } from "@/board/subject-links";
import { findWorstLimit } from "@/simulation/moved-limits";

import { isTimeoutOnly } from "./fix-reason";
import { SubjectLink } from "./subject-link";

import type { Command } from "kzkt/design/history";
import type { SolveResult } from "kzkt/simulation/output";
import type { ReactNode } from "react";

interface NoMoveInput {
  command: Command;
  /** The solve with the fix, at the traffic of the slider. */
  after: SolveResult;
}

interface NoMoveWords extends NoMoveInput {
  /** Runs after a click on the node in the sentence has selected it. */
  onSelect: () => void;
}

export interface NoMoveNote {
  lead: string;
  /** The errors that stay, where the design fails any request. */
  errors?: string;
  /** The node at its limit, where one is. */
  limitNodeId?: string;
}

const NO_ERRORS = formatErrorRate(0);

/**
 * The parts of the note. A node behind a call that nobody waits for can refuse requests while the
 * design fails none, so the errors and the limit are two parts.
 */
export const buildNoMoveNote = ({ command, after }: NoMoveInput): NoMoveNote => {
  const lead = isTimeoutOnly(command)
    ? "No figure changes at this traffic. A timeout puts an end to a wait, and here no call waits that long."
    : "No figure changes at this traffic.";
  const limitNodeId = findWorstLimit(after);
  if (limitNodeId === undefined) return { lead };

  const errors = formatErrorRateOf(after.system, after.system.errorRate);
  return errors === NO_ERRORS ? { lead, limitNodeId } : { lead, errors, limitNodeId };
};

/**
 * What the preview says where a fix moves no figure of the whole design: that none moves at this
 * traffic, and where a node is at its limit, the errors that stay and that node.
 */
export const describeNoMove = ({ onSelect, ...input }: NoMoveWords): ReactNode => {
  const { lead, errors, limitNodeId } = buildNoMoveNote(input);
  if (limitNodeId === undefined) return lead;

  const errorSentence = errors === undefined ? "" : ` Errors stay at ${errors}.`;
  const limit = toLinkedSubject("node", limitNodeId);
  return (
    <>
      {lead}
      {errorSentence} The bottleneck is{" "}
      <SubjectLink subject={limit} onSelect={onSelect} className="font-[inherit]" />.
    </>
  );
};
