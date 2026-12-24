import { toLinkedSubject } from "@/board/subject-links";
import { formatErrorRate } from "@/shared/lib/format";
import { findWorstLimit } from "@/simulation/moved-limits";

import { isTimeoutOnly } from "./fix-reason";
import { SubjectLink } from "./subject-link";

import type { Command } from "kzkt/design/history";
import type { SolveResult } from "kzkt/simulation/output";
import type { ReactNode } from "react";

interface NoMoveWords {
  command: Command;
  /** The solve with the fix, at the traffic of the slider. */
  after: SolveResult;
  /** Runs after a click on the node in the sentence has selected it. */
  onSelect: () => void;
}

/**
 * What the preview says where a fix moves no figure of the whole design: that none moves at this
 * traffic, and where a node is at its limit, the errors that stay and that node.
 */
export const describeNoMove = ({ command, after, onSelect }: NoMoveWords): ReactNode => {
  const limitNodeId = findWorstLimit(after);
  const lead = isTimeoutOnly(command)
    ? "No figure changes at this traffic. A timeout puts an end to a wait, and here no call waits that long."
    : "No figure changes at this traffic.";
  if (limitNodeId === undefined) return lead;

  const errors = formatErrorRate(after.system.errorRate);
  const limit = toLinkedSubject("node", limitNodeId);
  return (
    <>
      {lead} Errors stay at {errors}. The limit is{" "}
      <SubjectLink subject={limit} onSelect={onSelect} className="font-[inherit]" />.
    </>
  );
};
