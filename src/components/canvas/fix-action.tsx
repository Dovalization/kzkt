"use client";

import { cloneElement } from "react";

import { getNodeDisplayName } from "kzkt/design/display-name";
import { hasChangeFix } from "kzkt/registry/rule";
import { NEVER_SETTLES_RULE_ID } from "kzkt/simulation/unsettled-nodes";

import { toLinkedSubject } from "@/board/subject-links";
import { Button } from "@/components/ui/button";

import { FixPreview } from "./fix-preview";
import { NETWORK_FIELD, RETRY_BUDGET_FIELD, TIMEOUT_FIELD } from "./inspector/edge-fields";
import { MAX_REPLICAS_FIELD } from "./inspector/node-field-marks";
import { RATE_LIMIT_FIELD } from "./inspector/rate-limit-field";
import { components } from "./registry";
import { useSolution, useSolveInput } from "./solution-provider";
import { useShowInInspector } from "./use-show-in-inspector";

import type { AskFix, Rule } from "kzkt/registry/rule";
import type { Finding, FindingSubject } from "kzkt/simulation/output";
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

/** What the button for each figure says, the field that it leads to, and what holds the field. */
const ASK_FIELDS: Record<
  AskFix["field"],
  { label: string; selector: string; subjectKind: FindingSubject["kind"] }
> = {
  networkMs: { label: "Set network time", selector: NETWORK_FIELD, subjectKind: "edge" },
  timeoutMs: { label: "Show timeout", selector: TIMEOUT_FIELD, subjectKind: "edge" },
  maxReplicas: { label: "Show max replicas", selector: MAX_REPLICAS_FIELD, subjectKind: "node" },
  retryBudget: { label: "Show retry budget", selector: RETRY_BUDGET_FIELD, subjectKind: "edge" },
};

/** The button where the load of a loop never settles. */
const SET_RATE_LIMIT_LABEL = "Set a rate limit";

/** The words of the board's help with a finding. Undefined where it offers none. */
export const getFixLabel = (rule: Rule | undefined, finding: Finding): string | undefined => {
  if (finding.ruleId === NEVER_SETTLES_RULE_ID) return SET_RATE_LIMIT_LABEL;
  if (!rule?.fix) return undefined;
  return rule.fix.kind === "ask" ? ASK_FIELDS[rule.fix.field].label : "Preview fix";
};

/** The board's help with a finding: a fix to preview, or the way to a figure only the user knows. */
export function FixAction({ finding, rule, trigger, findFocusAfterApply }: FixActionProps) {
  if (finding.ruleId === NEVER_SETTLES_RULE_ID) {
    return <RateLimitAction finding={finding} trigger={trigger} />;
  }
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
 * Leads to the figure on the first subject of the finding that holds it, and changes nothing. A
 * subject with the figure leaves the finding, so the next press leads to the next subject.
 */
function AskAction({ finding, field, trigger }: AskActionProps) {
  const showInInspector = useShowInInspector();
  const { label, selector, subjectKind } = ASK_FIELDS[field];

  const showField = (): void => {
    const holder = finding.subjects.find((subject) => subject.kind === subjectKind);
    if (holder) showInInspector(toLinkedSubject(holder.kind, holder.id), selector);
  };

  return trigger ? (
    cloneElement(trigger, { onClick: showField })
  ) : (
    <Button variant="outline" size="sm" className="mt-1 self-start" onClick={showField}>
      {label}
    </Button>
  );
}

/**
 * Leads to the rate limit of the busiest node on a loop whose load never settles, and changes
 * nothing: the user knows what the limit is.
 */
function RateLimitAction({ finding, trigger }: Omit<AskActionProps, "field">) {
  const showInInspector = useShowInInspector();
  const solution = useSolution();
  const { design } = useSolveInput();
  const loopNodeIds = finding.subjects.flatMap((subject) =>
    subject.kind === "node" ? [subject.id] : [],
  );
  const getOfferedRps = (nodeId: string): number => solution.nodes[nodeId]?.offeredRps ?? 0;
  const busiest = loopNodeIds.reduce<string | undefined>(
    (best, nodeId) =>
      best === undefined || getOfferedRps(nodeId) > getOfferedRps(best) ? nodeId : best,
    undefined,
  );
  if (busiest === undefined) return null;

  const label = `${SET_RATE_LIMIT_LABEL} on ${getNodeDisplayName(busiest, design, components)}`;
  const showField = (): void => {
    showInInspector(toLinkedSubject("node", busiest), RATE_LIMIT_FIELD);
  };

  return trigger ? (
    cloneElement(trigger, { onClick: showField })
  ) : (
    <Button variant="outline" size="sm" className="mt-1 self-start" onClick={showField}>
      {label}
    </Button>
  );
}
