import { solve } from "kzkt/simulation/solver";
import { type BreakingPoint, readLadder } from "kzkt/simulation/traffic-sweep";

import type { Design } from "kzkt/design/design";
import type { NodeStatus } from "kzkt/primitives";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * What the story tries: the traffic every figure is read at, as a multiple of today's; the
 * replicas the second stop gives the node that breaks first; and what the third stop multiplies
 * that node's capacity per replica by.
 */
export const STORY_SETTINGS = { trafficFactor: 5, replicas: 4, capacityRatio: 2 } as const;
/** A change helps when it cuts the failures at the story's traffic by more than this share. */
const HELP_SHARE = 0.5;

const CAPACITY_PARAM = "replicaCapacityRps";

export interface StoryInput {
  design: Design;
  workload: WorkloadInput;
  registryVersion: string;
  components: ReadonlyMap<string, ComponentDefinition>;
}

/** Where a design first gives way, named. */
export interface StoryBreak {
  nodeId: string;
  label: string;
  trafficFactor: number;
  status: NodeStatus;
}

/** One design of the story: where it gives way, and what share of requests fails at the story's traffic. */
export interface StoryVariant {
  design: Design;
  firstBreak: StoryBreak | undefined;
  points: BreakingPoint[];
  recoversUpTo: number | undefined;
  errorRate: number;
}

/**
 * The three designs of the board demo, each solved in the user's browser: the example as it is,
 * with more replicas on the node that breaks first, and with twice that node's capacity.
 */
export interface LandingStory {
  base: StoryVariant;
  /** Absent when nothing breaks, so there is nothing to fix. */
  replicas: StoryVariant | undefined;
  capacity: StoryVariant | undefined;
}

const withNode = (
  design: Design,
  nodeId: string,
  change: (node: Design["nodes"][number]) => Design["nodes"][number],
): Design => ({
  ...design,
  nodes: design.nodes.map((node) => (node.id === nodeId ? change(node) : node)),
});

const readCapacity = (
  node: Design["nodes"][number],
  components: ReadonlyMap<string, ComponentDefinition>,
): number | undefined => {
  const stated = node.params?.[CAPACITY_PARAM];
  if (typeof stated === "number") return stated;
  const declared = components
    .get(node.componentId)
    ?.params.find((param) => param.key === CAPACITY_PARAM);
  return declared?.kind === "number" ? declared.default : undefined;
};

const solveVariant = (input: StoryInput, design: Design): StoryVariant => {
  const { components, workload, registryVersion } = input;
  const reading = readLadder({ design, workload, registryVersion }, components);
  const first = reading.points[0];
  const firstNode = first && design.nodes.find((node) => node.id === first.nodeId);
  const solution = solve(
    { design, workload, registryVersion, trafficFactor: STORY_SETTINGS.trafficFactor },
    { components },
  );

  return {
    design,
    firstBreak:
      first && firstNode
        ? {
            nodeId: first.nodeId,
            label: firstNode.label ?? first.nodeId,
            trafficFactor: first.atTrafficFactor,
            status: first.status,
          }
        : undefined,
    points: reading.points,
    recoversUpTo: reading.recoversUpTo,
    errorRate: solution.system.errorRate,
  };
};

/** The story, from the solver alone: no figure of it is written anywhere else. */
export const buildLandingStory = (input: StoryInput): LandingStory => {
  const base = solveVariant(input, input.design);
  const broken = base.firstBreak;
  const brokenNode = broken && input.design.nodes.find((node) => node.id === broken.nodeId);
  if (!broken || !brokenNode) return { base, replicas: undefined, capacity: undefined };

  const replicas = solveVariant(
    input,
    withNode(input.design, broken.nodeId, (node) => ({
      ...node,
      replicas: STORY_SETTINGS.replicas,
    })),
  );
  const capacityNow = readCapacity(brokenNode, input.components);
  const capacity =
    capacityNow === undefined
      ? undefined
      : solveVariant(
          input,
          withNode(input.design, broken.nodeId, (node) => ({
            ...node,
            params: {
              ...node.params,
              [CAPACITY_PARAM]: capacityNow * STORY_SETTINGS.capacityRatio,
            },
          })),
        );

  return { base, replicas, capacity };
};

/** Whether a change cut the failures at the story's traffic enough to say that it helps. */
export const isHelped = (base: StoryVariant, changed: StoryVariant): boolean =>
  changed.errorRate < base.errorRate * HELP_SHARE;
