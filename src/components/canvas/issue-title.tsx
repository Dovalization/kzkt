import { CONFIG_FILE } from "kzkt/cli/config";
import { isStricter } from "kzkt/simulation/rules/issues-pipeline";

import { PanelCardTitle } from "@/components/ui/panel";

import { FileName } from "./file-name";

import type { Severity } from "kzkt/registry/rule";

interface IssueTitleProps {
  title: string;
  /** The level that the issue counts at. Absent for a mark that is no issue. */
  severity: Severity | undefined;
  /** The level of the rule, where the config file gives the issue another one. */
  ruleSeverity: Severity | undefined;
}

const AS_THE_RULE_HAS_IT: Record<Severity, string> = {
  error: "an error",
  warn: "a warning",
  info: "a note",
};

/**
 * The title in the title bar of an issue. Where the config file changed the rule, a line under it
 * says so. The app writes no config file, so the line names the file.
 */
export function IssueTitle({ title, severity, ruleSeverity }: IssueTitleProps) {
  if (severity === undefined || ruleSeverity === undefined) {
    return <PanelCardTitle>{title}</PanelCardTitle>;
  }
  const change = isStricter(severity, ruleSeverity) ? "Raised" : "Lowered";

  return (
    <div className="flex min-w-0 flex-col">
      <PanelCardTitle>{title}</PanelCardTitle>
      <p className="text-xs text-muted-foreground">
        {change} from {AS_THE_RULE_HAS_IT[ruleSeverity]} in <FileName name={CONFIG_FILE} />
      </p>
    </div>
  );
}
