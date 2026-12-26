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
    title: "A key that has no effect",
    meaning: "The format does not have this key, so nothing reads its value.",
    howToFix: "Change the key to the name that the format has, or remove it.",
  },
  "unknown-entry": {
    ruleId: "file.unknown-entry",
    isSwitchable: true,
    severity: "info",
    title: "An entry that is not in the design",
    meaning: "A request class enters at a node that the design does not have.",
    howToFix: "Change `entryNodeId` to a node of the design, or remove the request class.",
  },
};

export const FILE_ISSUES: readonly IssueText[] = [UNREADABLE_FILE, ...Object.values(SLIP_ISSUES)];
