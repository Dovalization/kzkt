import { getEdge, getNode } from "kzkt/design/lookup";
import { isAwaited } from "kzkt/simulation/solver/edge";

import { toLinkedSubject } from "@/board/subject-links";

import { SubjectLink } from "./subject-link";

import type { Design } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { ChangeRule } from "kzkt/registry/rule";
import type { ReactNode } from "react";

/** Why the new value of a fix is what it is, for the line at the foot of its preview. */

type Components = ReadonlyMap<string, ComponentDefinition>;

const NAME_LIST = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

const HOLDS_DATA: ReadonlySet<string> = new Set(["datastore", "queue", "stream"]);

const listCommands = (command: Command): readonly Command[] =>
  command.op === "batch" ? command.commands : [command];

/** Whether every change of a fix is the timeout of a connection. */
export const isTimeoutOnly = (command: Command): boolean =>
  listCommands(command).every(
    (each) =>
      each.op === "patchEdge" && Object.keys(each.patch).every((key) => key === "timeoutMs"),
  );

const isRetryBudget = (command: Command): boolean =>
  listCommands(command).some((each) => each.op === "patchEdge" && each.patch.retry !== undefined);

/** The nodes that a fix gives another size. */
export const listSizedNodeIds = (command: Command): ReadonlySet<string> =>
  new Set(
    listCommands(command).flatMap((each) => (each.op === "setReplicas" ? [each.nodeId] : [])),
  );

const describeFanout = (command: Command, design: Design): string | undefined => {
  const patches = listCommands(command).flatMap((each) =>
    each.op === "patchEdge" && each.patch.fanout !== undefined
      ? [{ before: getEdge(design, each.edgeId)?.fanout, after: each.patch.fanout }]
      : [],
  );
  const [first, ...rest] = patches;
  if (!first) return undefined;

  const calls = first.after === 1 ? "One call" : `${first.after.toString()} calls`;
  const isSameBefore = rest.every((each) => each.before === first.before);
  const instead = isSameBefore && first.before !== undefined ? `, in place of ${first.before}` : "";
  return `${calls} for each request${instead}.`;
};

const describeSecondReplica = (
  nodeIds: readonly string[],
  design: Design,
  components: Components,
): string => {
  const hasData = nodeIds.some((nodeId) => {
    const component = components.get(getNode(design, nodeId)?.componentId ?? "");
    return component !== undefined && HOLDS_DATA.has(component.archetype);
  });
  return hasData
    ? "With a second replica, one can fail and the data is still there."
    : "With a second replica, one can fail and the other still responds.";
};

/** The nodes as links, with the commas and the "and" of a list in a sentence. */
const listNodeLinks = (nodeIds: readonly string[], onSelect: () => void): ReactNode =>
  NAME_LIST.formatToParts(nodeIds).map(({ type, value }) => {
    if (type === "literal") return value;
    const node = toLinkedSubject("node", value);
    return (
      <SubjectLink key={value} subject={node} onSelect={onSelect} className="font-[inherit]" />
    );
  });

interface FixReasonWords {
  rule: ChangeRule;
  command: Command;
  design: Design;
  components: Components;
  /** Runs after a click on a node in the sentence has selected it. */
  onSelect: () => void;
}

export const writeFixReason = ({
  rule,
  command,
  design,
  components,
  onSelect,
}: FixReasonWords): ReactNode => {
  const { field, valueFrom } = rule.fix;
  const sizedIds = [...listSizedNodeIds(command)];
  const names = listNodeLinks(sizedIds, onSelect);
  const isOne = sizedIds.length === 1;
  const callsIn = design.edges.filter((edge) => sizedIds.includes(edge.to.nodeId));
  const isSentOnlyMessages = callsIn.length > 0 && !callsIn.some(isAwaited);

  // A budget takes the place of the change that the rule names, and of its reason.
  if (isRetryBudget(command)) return "Past the budget, a failed call is not tried again.";

  switch (valueFrom?.kind) {
    case "callerWait": {
      const { marginFactor, percentile, trafficFactor } = valueFrom;
      const subject = command.op === "batch" ? "Each timeout" : "The timeout";
      return `${subject} is ${marginFactor.toString()} times the wait (${percentile}) at ${trafficFactor.toString()}× the traffic.`;
    }
    case "replicasThatRefuseNothing":
      return (
        <>
          {isOne ? "At this size" : "At these sizes"}, {names} no longer{" "}
          {isOne ? "refuses" : "refuse"} {isSentOnlyMessages ? "messages" : "requests"}.
        </>
      );
    case "replicasForUtilisation":
      return (
        <>
          The smallest size at which {names} {isOne ? "is" : "are"} not full.
        </>
      );
    case "replicasForTimeoutRate":
      return "The smallest size at which few calls time out.";
    case "scaleOutSearch":
      return "The smallest size at which the retries stay low.";
    case undefined:
      break;
  }

  if (field === "awaited") return "Nobody waits for a connection that stays open.";
  if (field === "fanout") return describeFanout(command, design);
  return sizedIds.length > 0 ? describeSecondReplica(sizedIds, design, components) : undefined;
};
