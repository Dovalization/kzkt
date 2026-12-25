"use client";

import { cloneElement } from "react";

import { getNodeDisplayName } from "kzkt/design/display-name";
import { hasChangeFix } from "kzkt/registry/rule";
import { NEVER_SETTLES_RULE_ID } from "kzkt/simulation/unsettled-nodes";

import { toLinkedSubject } from "@/board/subject-links";
import { Button } from "@/components/ui/button";

import { FixPreview } from "./fix-preview";
import { NETWORK_FIELD, TIMEOUT_FIELD } from "./inspector/edge-fields";
import { components } from "./registry";
import { useSolution, useSolveInput } from "./solution-provider";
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
  timeoutMs: { label: "Show timeout", selector: TIMEOUT_FIELD },
};

/** The field of the inspector that a loop whose load never settles leads to. */
const RATE_LIMIT_FIELD = "[data-node-field=rateLimitRps]";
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
