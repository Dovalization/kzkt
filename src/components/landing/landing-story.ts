import { solve } from "kzkt/simulation/solver";
import {
  type BreakingPoint,
  readLadder,
  TRAFFIC_LADDER,
  TRAFFIC_STEP,
} from "kzkt/simulation/traffic-sweep";

import type { Design } from "kzkt/design/design";
import type { NodeStatus } from "kzkt/primitives";
import type { Archetype, ComponentDefinition } from "kzkt/registry/component";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * What the story tries on the node that breaks first: the second stop multiplies its replicas by
 * this, and the third stop its capacity per replica. The third stop's headline says "twice".
 */
export const STORY_SETTINGS = { replicaRatio: 2, capacityRatio: 2 } as const;
/** A change helps when it cuts the failures at the story's traffic by more than this share. */
const HELP_SHARE = 0.5;
/** A failure share the page calls bad, and the story's traffic is the first where requests fail so. */
export const BAD_SHARE = 0.01;
/** The story's traffic sits at least this far past the first break, on the traffic's half steps. */
const PAST_BREAK_RATIO = 1.15;
/** The page's traffic moves in steps of this many slider steps: each one is a solve. */
export const STORY_STEP_RATIO = 2;
const STORY_TRAFFIC_STEP = STORY_STEP_RATIO * TRAFFIC_STEP;
const LAST_RUNG = TRAFFIC_LADDER.at(-1) ?? 16;
/** The rail of the traffic bar runs to the first of these that holds the story. */
const RAIL_ENDS = [8, LAST_RUNG] as const;

const CAPACITY_PARAM = "replicaCapacityRps";

export interface StoryInput {
  design: Design;
  workload: WorkloadInput;
  registryVersion: string;
  components: ReadonlyMap<string, ComponentDefinition>;
}

/** Where a design first gives way, named, with the kind of part that gives way. */
export interface StoryBreak {
  nodeId: string;
  label: string;
  archetype: Archetype | undefined;
  trafficFactor: number;
  status: NodeStatus;
}

/** One design of the story: where it gives way, and what share of requests fails at the story's traffic. */
export interface StoryVariant {
  design: Design;
  firstBreak: StoryBreak | undefined;
  points: BreakingPoint[];
  errorRate: number;
}

/**
 * The three designs of the board demo, each solved in the user's browser: the example as it is,
 * with more replicas on the node that breaks first, and with twice that node's capacity.
 */
export interface LandingStory {
  /** The traffic every figure of the demo is read at: past the first break, where requests fail. */
  trafficFactor: number;
  base: StoryVariant;
  /** Absent when nothing breaks, so there is nothing to fix. */
  replicas: StoryVariant | undefined;
  /** How many replicas the second stop gives the node that breaks first. */
  replicaCount: number | undefined;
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

const getErrorRate = (input: StoryInput, design: Design, trafficFactor: number): number =>
  solve(
    { design, workload: input.workload, registryVersion: input.registryVersion, trafficFactor },
    { components: input.components },
  ).system.errorRate;

type StoryBreaks = Pick<StoryVariant, "firstBreak" | "points">;

const readBreaks = (input: StoryInput, design: Design): StoryBreaks => {
  const { components, workload, registryVersion } = input;
  const reading = readLadder({ design, workload, registryVersion }, components);
  const first = reading.points[0];
  const firstNode = first && design.nodes.find((node) => node.id === first.nodeId);

  return {
    firstBreak:
      first && firstNode
        ? {
            nodeId: first.nodeId,
            label: firstNode.label ?? first.nodeId,
            archetype: components.get(firstNode.componentId)?.archetype,
            trafficFactor: first.atTrafficFactor,
            status: first.status,
          }
        : undefined,
    points: reading.points,
  };
};

const solveVariant = (
  input: StoryInput,
  design: Design,
  trafficFactor: number,
  breaks: StoryBreaks = readBreaks(input, design),
): StoryVariant => ({ design, ...breaks, errorRate: getErrorRate(input, design, trafficFactor) });

/**
 * The traffic the demo is told at: the first half step past the first break where a bad share of
 * requests fails, or the end of the ladder when no such step comes.
 */
const getStoryTrafficFactor = (input: StoryInput, breakFactor: number | undefined): number => {
  if (breakFactor === undefined) return LAST_RUNG;
  const fromFactor =
    Math.ceil((breakFactor * PAST_BREAK_RATIO) / STORY_TRAFFIC_STEP) * STORY_TRAFFIC_STEP;
  const stepCount = Math.max(0, Math.floor((LAST_RUNG - fromFactor) / STORY_TRAFFIC_STEP)) + 1;
  const candidates = Array.from(
    { length: stepCount },
    (_, index) => fromFactor + index * STORY_TRAFFIC_STEP,
  );
  return (
    candidates.find((factor) => getErrorRate(input, input.design, factor) >= BAD_SHARE) ??
    Math.min(fromFactor, LAST_RUNG)
  );
};

/** The story, from the solver alone: no figure of it is written anywhere else. */
export const buildLandingStory = (input: StoryInput): LandingStory => {
  const baseBreaks = readBreaks(input, input.design);
  const trafficFactor = getStoryTrafficFactor(input, baseBreaks.firstBreak?.trafficFactor);
  const base = solveVariant(input, input.design, trafficFactor, baseBreaks);
  const broken = base.firstBreak;
  const brokenNode = broken && input.design.nodes.find((node) => node.id === broken.nodeId);
  if (!broken || !brokenNode) {
    return {
      trafficFactor,
      base,
      replicas: undefined,
      replicaCount: undefined,
      capacity: undefined,
    };
  }

  const replicaCount = (brokenNode.replicas ?? 1) * STORY_SETTINGS.replicaRatio;
  const replicas = solveVariant(
    input,
    withNode(input.design, broken.nodeId, (node) => ({ ...node, replicas: replicaCount })),
    trafficFactor,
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
          trafficFactor,
        );

  return { trafficFactor, base, replicas, replicaCount, capacity };
};

/** Where the traffic bar's rail ends: far enough for the story's traffic and its first break. */
export const getRailEnd = (story: LandingStory | undefined): number => {
  const farthest = Math.max(story?.trafficFactor ?? 0, story?.base.firstBreak?.trafficFactor ?? 0);
  return RAIL_ENDS.find((end) => end >= farthest) ?? LAST_RUNG;
};

/** Whether a change cut the failures at the story's traffic enough to say that it helps. */
export const isHelped = (base: StoryVariant, changed: StoryVariant): boolean =>
  changed.errorRate < base.errorRate * HELP_SHARE;
