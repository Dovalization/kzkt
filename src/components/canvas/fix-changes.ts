import { getEdgeDisplayName, getNodeDisplayName } from "kzkt/design/display-name";
import { getEdge, getNode } from "kzkt/design/lookup";
import { listDeclaredValues } from "kzkt/simulation/solver/by-request-class";

import { type LinkedSubject, toLinkedSubject } from "@/board/subject-links";
import { plural } from "@/shared/lib/format";

import { getCallLabel } from "./inspector/edge-call-menu";

import type { Design, Edge, EdgePatch, NodeInstance } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { SolveInput } from "kzkt/simulation/output";

/** What a fix changes, as the lines of its preview. */

/** A setting before and after. Each value has its unit in it. */
export interface SettingChange {
  label: string;
  before: string;
  after: string;
}

/** Everything that a fix changes on one node or one edge. */
export interface SubjectChange {
  subject: LinkedSubject;
  settings: readonly SettingChange[];
}

type Components = ReadonlyMap<string, ComponentDefinition>;

const NO_VALUE = "None";

/** An edge can hold one value for each request class, and a fix writes one value for all of them. */
const VALUE_FOR_EACH_CLASS = "By request";

const CALL_FIELDS: ReadonlySet<string> = new Set(["mode", "awaited"]);

const describeValue = (value: unknown, unit = ""): string => {
  if (value === undefined) return NO_VALUE;
  return typeof value === "object" ? VALUE_FOR_EACH_CLASS : `${String(value)}${unit}`;
};

/** The budget of the calls that retry, as the inspector writes it. */
const describeBudget = (retry: Edge["retry"]): string => {
  const budgets = listDeclaredValues(retry)
    .filter((policy) => policy.attempts >= 2)
    .map((policy) =>
      policy.budgetShare === undefined
        ? NO_VALUE
        : `${String(Math.round(policy.budgetShare * 10000) / 100)}%`,
    );
  const [first = NO_VALUE, ...others] = budgets;
  return others.every((each) => each === first) ? first : VALUE_FOR_EACH_CLASS;
};

/** One line for each field that a person sets. The call is one setting that the edge keeps in two fields. */
const listEdgeSettings = (edge: Edge, patch: EdgePatch): SettingChange[] => {
  const patched: Edge = { ...edge, ...patch } as Edge;
  const isCallChanged = Object.keys(patch).some((key) => CALL_FIELDS.has(key));
  const call = isCallChanged
    ? [{ label: "Call", before: getCallLabel(edge), after: getCallLabel(patched) }]
    : [];

  const others = Object.keys(patch)
    .filter((key) => !CALL_FIELDS.has(key))
    .map((key): SettingChange => {
      if (key === "timeoutMs") {
        return {
          label: "Timeout",
          before: describeValue(edge.timeoutMs, "ms"),
          after: describeValue(patched.timeoutMs, "ms"),
        };
      }
      if (key === "retry") {
        return {
          label: "Retry budget",
          before: describeBudget(edge.retry),
          after: describeBudget(patched.retry),
        };
      }
      return {
        label: key === "fanout" ? "Fan-out" : key,
        before: describeValue(edge[key as keyof Edge]),
        after: describeValue(patched[key as keyof Edge]),
      };
    });
  return [...call, ...others];
};

/** The setting by the label and the default that the inspector shows for it. */
const describeParam = (
  node: NodeInstance,
  key: string,
  after: unknown,
  components: Components,
): SettingChange => {
  const spec = components.get(node.componentId)?.params.find((param) => param.key === key);
  const registryDefault = spec && "default" in spec ? spec.default : undefined;
  return {
    label: spec?.label ?? key,
    before: describeValue(node.params?.[key] ?? registryDefault),
    after: describeValue(after),
  };
};

const readCommand = (
  command: Command,
  design: Design,
  components: Components,
): SubjectChange | undefined => {
  if (command.op === "patchEdge") {
    const edge = getEdge(design, command.edgeId);
    return (
      edge && {
        subject: toLinkedSubject("edge", edge.id),
        settings: listEdgeSettings(edge, command.patch),
      }
    );
  }
  if (command.op !== "setReplicas" && command.op !== "setParam") return undefined;

  const node = getNode(design, command.nodeId);
  if (!node) return undefined;
  const setting =
    command.op === "setReplicas"
      ? {
          label: "Replicas",
          before: node.replicas.toString(),
          after: command.replicas.toString(),
        }
      : describeParam(node, command.key, command.value, components);
  return { subject: toLinkedSubject("node", node.id), settings: [setting] };
};

/** One entry for each node or edge, in the order that the fix names them, with all of its settings. */
export const listSubjectChanges = (
  command: Command,
  design: Design,
  components: Components,
): readonly SubjectChange[] => {
  const commands = command.op === "batch" ? command.commands : [command];
  const bySubject = new Map<string, SubjectChange>();
  commands.forEach((each) => {
    const change = readCommand(each, design, components);
    if (!change) return;
    const key = JSON.stringify(change.subject);
    const settings = [...(bySubject.get(key)?.settings ?? []), ...change.settings];
    bySubject.set(key, { subject: change.subject, settings });
  });
  return [...bySubject.values()];
};

/** The kinds of setting that changed, as the start of a title. Three or more are "Settings". */
const formatSettingNames = (changes: readonly SubjectChange[]): string => {
  const labels = changes.flatMap((change) => change.settings.map((each) => each.label));
  const [first, second, ...others] = [...new Set(labels)];
  if (first === undefined || others.length > 0) return "Settings";
  return second === undefined ? first : `${first} and ${second.toLowerCase()}`;
};

/** One subject by its name, more of them by their count: "3 nodes", "2 connections". */
const formatSubjects = (
  changes: readonly SubjectChange[],
  { design, workload }: Pick<SolveInput, "design" | "workload">,
  components: Components,
): string => {
  const [only] = changes;
  if (changes.length === 1 && only) {
    const { subject } = only;
    if (subject.kind === "node") return getNodeDisplayName(subject.nodeId, design, components);
    if (subject.kind === "edge") {
      return getEdgeDisplayName(subject.edgeId, design, components, workload.requestClasses);
    }
  }
  const nodeCount = changes.filter((change) => change.subject.kind === "node").length;
  const edgeCount = changes.length - nodeCount;
  return [
    ...(nodeCount > 0 ? [plural(nodeCount, "node", "nodes")] : []),
    ...(edgeCount > 0 ? [plural(edgeCount, "edge", "edges")] : []),
  ].join(" and ");
};

/** The title of the toast after a fix: "Timeout added to 2 edges". */
export const describeApplied = (
  changes: readonly SubjectChange[],
  input: Pick<SolveInput, "design" | "workload">,
  components: Components,
): string => {
  const isAdded = changes.every((change) =>
    change.settings.every((each) => each.before === NO_VALUE),
  );
  const verb = isAdded ? "added to" : "changed on";
  return `${formatSettingNames(changes)} ${verb} ${formatSubjects(changes, input, components)}`;
};
