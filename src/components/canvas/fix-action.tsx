"use client";

import { cloneElement } from "react";

import { hasChangeFix } from "kzkt/registry/rule";

import { toLinkedSubject } from "@/board/subject-links";
import { Button } from "@/components/ui/button";

import { FixPreview } from "./fix-preview";
import { NETWORK_FIELD } from "./inspector/edge-fields";
import { useShowInInspector } from "./use-show-in-inspector";

import type { AskFix, Rule } from "kzkt/registry/rule";
import type { Finding } from "kzkt/simulation/output";
import type { ReactElement } from "react";

interface FixActionProps {
  finding: Finding;
  /** Absent for a finding of the solver, which has no rule. */
  rule: Rule | undefined;
  /** What the user presses. Without one, a button with the words of `getFixLabel`. */
  trigger?: ReactElement<{ onClick?: () => void }>;
  /** Where the focus goes after Apply, where the fix takes what opened it off the screen. */
  findFocusAfterApply?: (() => HTMLElement | null) | undefined;
}

interface AskActionProps {
  finding: Finding;
  field: AskFix["field"];
  trigger: NonNullable<FixActionProps["trigger"]> | undefined;
}

/** What the button for each figure says, and the field of the inspector that it leads to. */
const ASK_FIELDS: Record<AskFix["field"], { label: string; selector: string }> = {
  networkMs: { label: "Set network time", selector: NETWORK_FIELD },
};

/** The words of the board's help with a finding. Undefined where its rule offers none. */
export const getFixLabel = (rule: Rule | undefined): string | undefined => {
  if (!rule?.fix) return undefined;
  return rule.fix.kind === "ask" ? ASK_FIELDS[rule.fix.field].label : "Preview fix";
};

/** The board's help with a finding: a fix to preview, or the way to a figure only the user knows. */
export function FixAction({ finding, rule, trigger, findFocusAfterApply }: FixActionProps) {
  if (!rule?.fix) return null;
  if (hasChangeFix(rule)) {
    return (
      <FixPreview
        finding={finding}
        rule={rule}
        findFocusAfterApply={findFocusAfterApply}
        {...(trigger && { trigger })}
      />
    );
  }
  return rule.fix.kind === "ask" ? (
    <AskAction finding={finding} field={rule.fix.field} trigger={trigger} />
  ) : null;
}

/**
 * Leads to the figure on the first edge of the finding, and changes nothing. An edge with the
 * figure leaves the finding, so the next press leads to the next edge.
 */
function AskAction({ finding, field, trigger }: AskActionProps) {
  const showInInspector = useShowInInspector();
  const { label, selector } = ASK_FIELDS[field];

  const showField = (): void => {
    const edge = finding.subjects.find((subject) => subject.kind === "edge");
    if (edge) showInInspector(toLinkedSubject("edge", edge.id), selector);
  };

  return trigger ? (
    cloneElement(trigger, { onClick: showField })
  ) : (
    <Button variant="outline" size="sm" className="mt-1 self-start" onClick={showField}>
      {label}
    </Button>
  );
}
