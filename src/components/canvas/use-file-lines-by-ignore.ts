import { SLIP_ISSUES } from "kzkt/cli/file-issues";

import { useIgnoredIssues } from "./findings-provider";
import { useFileLines } from "./use-file-slips";

import type { FileLines } from "./use-file-slips";
import type { FileSlip } from "kzkt/design/format/slips";

/** The lines about the file, with those of a switched-off rule apart. */
export const useFileLinesByIgnore = (): FileLines & { ignoredSlips: readonly FileSlip[] } => {
  const lines = useFileLines();
  const { ruleIds } = useIgnoredIssues();
  const isIgnored = (slip: FileSlip) => ruleIds.has(SLIP_ISSUES[slip.kind].ruleId);

  return {
    ...lines,
    slips: lines.slips.filter((slip) => !isIgnored(slip)),
    ignoredSlips: lines.slips.filter(isIgnored),
  };
};
