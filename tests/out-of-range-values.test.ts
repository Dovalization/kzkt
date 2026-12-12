import { buildStarterDesign } from "kzkt/design/new-design";
import { COMPONENT_REGISTRY, REGISTRY_VERSION, RULES, SCENARIOS } from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import type { Design, Edge, NodeInstance } from "kzkt/design/design";
import type { SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * Invariant 6 with values out of range: a visitor types nonsense into a field. Each numeric value a
 * design can hold is set, one at a time, to each value below. The solve must not throw, and it
 * must give finite figures on every node, or a finding that names the value.
 */
const OUT_OF_RANGE_VALUES = [Number.NaN, Number.POSITIVE_INFINITY, -1, 0, 1e18];

interface Case {
  name: string;
  /** What a finding must name for a non-finite figure to be accepted: the field's key or label. */
  names: string[];
  subjectId: string;
  design: Design;
  workload: WorkloadInput;
}

const NODE_FIGURES = [
  "offeredRps",
  "throughputRps",
  "utilisation",
  "backlog",
  "latencyP99Ms",
  "errorRate",
] as const;
const SYSTEM_FIGURES = [
  "totalRps",
  "p50",
  "p95",
  "p99",
  "errorRate",
  "availability",
  "costUnits",
] as const;

const nonFiniteFigures = (result: SolveResult): string[] => [
  ...Object.entries(result.nodes).flatMap(([nodeId, node]) =>
    NODE_FIGURES.filter((figure) => !Number.isFinite(node[figure])).map(
      (figure) => `${nodeId}.${figure}=${String(node[figure])}`,
    ),
  ),
  ...SYSTEM_FIGURES.filter((figure) => !Number.isFinite(result.system[figure])).map(
    (figure) => `system.${figure}=${String(result.system[figure])}`,
  ),
];

const namesTheValue = (testCase: Case, result: SolveResult): boolean =>
  collectFindings(
    RULES,
    buildRuleContext(testCase.design, result, COMPONENT_REGISTRY, testCase.workload),
  ).some((finding) => {
    const text = `${finding.title} ${finding.message}`.toLowerCase();
    return (
      finding.subjects.some((subject) => subject.id === testCase.subjectId) &&
      testCase.names.some((name) => text.includes(name.toLowerCase()))
    );
  });

const checkoutScenario = SCENARIOS.get("checkout.fan-out");
if (!checkoutScenario) throw new Error("the corpus should carry checkout.fan-out");
const checkout = buildStarterDesign(checkoutScenario);
const checkoutWorkload = checkoutScenario.workload;

const withNode = (
  design: Design,
  nodeId: string,
  change: (node: NodeInstance) => NodeInstance,
) => ({
  ...design,
  nodes: design.nodes.map((node) => (node.id === nodeId ? change(node) : node)),
});

const withEdge = (design: Design, edgeId: string, change: (edge: Edge) => Edge) => ({
  ...design,
  edges: design.edges.map((edge) => (edge.id === edgeId ? change(edge) : edge)),
});

/** One node of a component behind a client, so every component's fields are reached. */
const behindAClient = (componentId: string): Design => {
  const component = COMPONENT_REGISTRY.get(componentId);
  if (componentId === "client" || !component) {
    return {
      title: componentId,
      nodes: [{ id: "client", componentId: "client", replicas: 1 }],
      edges: [],
    };
  }
  return {
    title: componentId,
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "subject", componentId: componentId, replicas: 2 },
    ],
    edges: [
      {
        id: "client-subject",
        from: { nodeId: "client" },
        to: { nodeId: "subject" },
        mode: component.inboundEdgeMode ?? "sync",
        fanout: 1,
      },
    ],
  };
};

const componentCases = (): Case[] =>
  [...COMPONENT_REGISTRY.values()].flatMap((component) => {
    const design = behindAClient(component.id);
    const subjectId = component.id === "client" ? "client" : "subject";
    return component.params
      .filter((param) => param.kind === "number")
      .flatMap((param) =>
        OUT_OF_RANGE_VALUES.map((value) => ({
          name: `${component.id} param ${param.key} = ${String(value)}`,
          names: [param.key, param.label],
          subjectId,
          design: withNode(design, subjectId, (node) => ({
            ...node,
            params: { ...node.params, [param.key]: value },
          })),
          workload: buildDefaultWorkload("client"),
        })),
      );
  });

/** The same fields on the nodes of a starter, where calls go downstream and the pool model runs. */
const starterParamCases = (): Case[] =>
  checkout.nodes.flatMap((target) =>
    (COMPONENT_REGISTRY.get(target.componentId)?.params ?? [])
      .filter((param) => param.kind === "number")
      .flatMap((param) =>
        OUT_OF_RANGE_VALUES.map((value) => ({
          name: `node ${target.id} param ${param.key} = ${String(value)}`,
          names: [param.key, param.label],
          subjectId: target.id,
          design: withNode(checkout, target.id, (node) => ({
            ...node,
            params: { ...node.params, [param.key]: value },
          })),
          workload: checkoutWorkload,
        })),
      ),
  );

/** Every number field of every node of a starter at 1e18 at once. */
const everyFieldAtOnce = (): Case[] => [
  {
    name: "every number field of every node = 1e18",
    names: ["Value outside its range"],
    subjectId: checkout.nodes[0]?.id ?? "",
    design: {
      ...checkout,
      nodes: checkout.nodes.map((node) => ({
        ...node,
        params: Object.fromEntries(
          (COMPONENT_REGISTRY.get(node.componentId)?.params ?? [])
            .filter((param) => param.kind === "number")
            .map((param) => [param.key, 1e18]),
        ),
      })),
    },
    workload: checkoutWorkload,
  },
];

const NODE_FIELDS: {
  field: string;
  label: string;
  set: (node: NodeInstance, value: number) => NodeInstance;
}[] = [
  { field: "replicas", label: "Replicas", set: (node, value) => ({ ...node, replicas: value }) },
  {
    field: "autoscale.maxReplicas",
    label: "Max replicas",
    set: (node, value) => ({ ...node, autoscale: { ...node.autoscale, maxReplicas: value } }),
  },
  {
    field: "autoscale.targetUtilisation",
    label: "Target utilisation",
    set: (node, value) => ({
      ...node,
      autoscale: { maxReplicas: node.autoscale?.maxReplicas ?? 8, targetUtilisation: value },
    }),
  },
  {
    field: "observed.rps",
    label: "Observed rate",
    set: (node, value) => ({ ...node, observed: { ...node.observed, rps: value } }),
  },
  {
    field: "observed.p50Ms",
    label: "Observed p50",
    set: (node, value) => ({ ...node, observed: { ...node.observed, p50Ms: value } }),
  },
  {
    field: "observed.p99Ms",
    label: "Observed p99",
    set: (node, value) => ({ ...node, observed: { ...node.observed, p99Ms: value } }),
  },
];

const nodeCases = (): Case[] =>
  checkout.nodes.flatMap((target) =>
    NODE_FIELDS.flatMap(({ field, label, set }) =>
      OUT_OF_RANGE_VALUES.map((value) => ({
        name: `node ${target.id} ${field} = ${String(value)}`,
        names: [field.split(".").at(-1) ?? field, label],
        subjectId: target.id,
        design: withNode(checkout, target.id, (node) => set(node, value)),
        workload: checkoutWorkload,
      })),
    ),
  );

const EDGE_FIELDS: { field: string; label: string; set: (edge: Edge, value: number) => Edge }[] = [
  { field: "fanout", label: "Fan-out", set: (edge, value) => ({ ...edge, fanout: value }) },
  { field: "share", label: "Share", set: (edge, value) => ({ ...edge, share: value }) },
  { field: "networkMs", label: "Network", set: (edge, value) => ({ ...edge, networkMs: value }) },
  { field: "timeoutMs", label: "Timeout", set: (edge, value) => ({ ...edge, timeoutMs: value }) },
  {
    field: "retry.attempts",
    label: "Attempts",
    set: (edge, value) => ({ ...edge, retry: { attempts: value } }),
  },
  {
    field: "retry.budget",
    label: "Retry budget",
    set: (edge, value) => ({ ...edge, retry: { attempts: 3, budgetShare: value } }),
  },
  {
    field: "circuitBreaker.errorThreshold",
    label: "Error threshold",
    set: (edge, value) => ({ ...edge, circuitBreaker: { errorRateThreshold: value } }),
  },
  {
    field: "circuitBreaker.openMs",
    label: "Open for",
    set: (edge, value) => ({ ...edge, circuitBreaker: { errorRateThreshold: 0.5, openMs: value } }),
  },
  {
    field: "circuitBreaker.halfOpenProbes",
    label: "Probes",
    set: (edge, value) => ({
      ...edge,
      circuitBreaker: { errorRateThreshold: 0.5, halfOpenProbes: value },
    }),
  },
  {
    field: "circuitBreaker.openFraction",
    label: "Open fraction",
    set: (edge, value) => ({
      ...edge,
      circuitBreaker: { errorRateThreshold: 0.5, openShare: value },
    }),
  },
];

const edgeCases = (): Case[] =>
  checkout.edges.flatMap((target) =>
    EDGE_FIELDS.flatMap(({ field, label, set }) =>
      OUT_OF_RANGE_VALUES.map((value) => ({
        name: `edge ${target.id} ${field} = ${String(value)}`,
        names: [field.split(".").at(-1) ?? field, label],
        subjectId: target.id,
        design: withEdge(checkout, target.id, (edge) => set(edge, value)),
        workload: checkoutWorkload,
      })),
    ),
  );

const WORKLOAD_FIELDS: {
  field: string;
  set: (workload: WorkloadInput, value: number) => WorkloadInput;
}[] = [
  { field: "rps", set: (workload, value) => ({ ...workload, rps: value }) },
  {
    field: "request class share",
    set: (workload, value) => ({
      ...workload,
      requestClasses: workload.requestClasses.map((requestClass, index) =>
        index === 0 ? { ...requestClass, traffic: { share: value } } : requestClass,
      ),
    }),
  },
  {
    field: "request class rps",
    set: (workload, value) => ({
      ...workload,
      requestClasses: workload.requestClasses.map((requestClass, index) =>
        index === 0 ? { ...requestClass, traffic: { rps: value } } : requestClass,
      ),
    }),
  },
  {
    field: "request class payloadBytes",
    set: (workload, value) => ({
      ...workload,
      requestClasses: workload.requestClasses.map((requestClass, index) =>
        index === 0 ? { ...requestClass, payloadBytes: value } : requestClass,
      ),
    }),
  },
];

const workloadCases = (): Case[] =>
  WORKLOAD_FIELDS.flatMap(({ field, set }) =>
    OUT_OF_RANGE_VALUES.map((value) => ({
      name: `workload ${field} = ${String(value)}`,
      names: [field.split(" ").at(-1) ?? field],
      subjectId: "",
      design: checkout,
      workload: set(checkoutWorkload, value),
    })),
  );

describe.each([
  ["a component field", componentCases()],
  ["a component field in a starter", starterParamCases()],
  ["every field at once", everyFieldAtOnce()],
  ["a node setting", nodeCases()],
  ["an edge setting", edgeCases()],
  ["the workload", workloadCases()],
])("each numeric value of %s at an out-of-range value", (_kind, cases) => {
  it.each(cases.map((testCase) => [testCase.name, testCase] as const))(
    "%s gives finite figures, or a finding that names it",
    (_name, testCase) => {
      const result = solve(
        {
          design: testCase.design,
          workload: testCase.workload,
          trafficFactor: 1,
          registryVersion: REGISTRY_VERSION,
        },
        { components: COMPONENT_REGISTRY },
      );
      const nonFinite = nonFiniteFigures(result);
      if (nonFinite.length === 0) return;

      expect(namesTheValue(testCase, result), nonFinite.join(", ")).toBe(true);
    },
  );
});
