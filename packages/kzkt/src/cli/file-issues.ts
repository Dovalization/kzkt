import { SLIP_TEXTS } from "kzkt/design/format/slips";

import type { IssueText } from "./explain";
import type { FileSlip } from "kzkt/design/format/slips";

/** What a check says about a design file, and not about the design in it. */

export const UNREADABLE_FILE: IssueText = {
  ruleId: "kzkt.unreadable",
  isSwitchable: false,
  severity: "error",
  title: "A file that cannot be read",
  meaning: "The report has no issue and no figure for this design, and the build fails.",
  howToFix: "Read the reason on the line of the file, and correct the file.",
};

export const SLIP_ISSUES: Record<FileSlip["kind"], IssueText> = {
  "unread-key": {
    ruleId: "file.unread-key",
    isSwitchable: true,
    severity: "info",
    ...SLIP_TEXTS["unread-key"],
  },
  "unknown-entry": {
    ruleId: "file.unknown-entry",
    isSwitchable: true,
    severity: "info",
    ...SLIP_TEXTS["unknown-entry"],
  },
  "unknown-place": {
    ruleId: "file.unknown-place",
    isSwitchable: true,
    severity: "info",
    ...SLIP_TEXTS["unknown-place"],
  },
};

export const FILE_ISSUES: readonly IssueText[] = [UNREADABLE_FILE, ...Object.values(SLIP_ISSUES)];
