import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { hasChangeFix } from "kzkt/registry/rule";
import { expect, waitFor, within } from "storybook/test";

import { useFindings } from "@/components/canvas/findings-provider";
import { FixPreview } from "@/components/canvas/fix-preview";
import { rules, scenarios } from "@/components/canvas/registry";
import { useSolveInput } from "@/components/canvas/solution-provider";

import { AFTER_THE_SOLVE, canvasHarness } from "./harness";

import type { CanvasScene } from "@/app/scenes";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Design } from "kzkt/design/design";
import type { ChangeRule } from "kzkt/registry/rule";

/**
 * What a rule's fix would actually do, before you take it: one block for each node or edge that
 * changes, then what the whole design does with it.
 *
 * A rule that can prove its fix offers to apply it, and the preview is the proof: it solves the
 * design again with the change applied. What goes as expected is not said. A yellow or a red message
 * says what does not.
 *
 * Each story is a starter of the registry with a real finding, so no figure is written by hand.
 */

interface FixOfProps {
  ruleId: string;
  /** The traffic of the story. Nothing shows until the solve of it is in. */
  trafficFactor?: number;
  /** Changes the rule's own fix, for a state that no rule of the registry reaches. */
  adjust?: (rule: ChangeRule) => ChangeRule;
}

function FixOf({ ruleId, trafficFactor = 1, adjust }: FixOfProps) {
  const solvedTrafficFactor = useSolveInput().trafficFactor;
  const finding = useFindings().find((each) => each.ruleId === ruleId);
  const rule = rules.filter(hasChangeFix).find((each) => each.id === ruleId);
  if (solvedTrafficFactor !== trafficFactor) return null;
  if (!finding || !rule) return <p>The design has no issue of the rule {ruleId}.</p>;
  return <FixPreview finding={finding} rule={adjust ? adjust(rule) : rule} />;
}

const screen = within(document.body);

const meta = {
  title: "Canvas/FixPreview",
  component: FixOf,
  tags: ["autodocs"],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole("button", { name: "Preview fix" }, AFTER_THE_SOLVE),
    );
    await screen.findByRole("button", { name: /^(Apply|Show) / }, AFTER_THE_SOLVE);
  },
} satisfies Meta<typeof FixOf>;

export default meta;

type Story = StoryObj<typeof meta>;

const RETRY = "retry.without-timeout";
const ONE_REPLICA = "spof.single-instance-store";
const FULL_TARGET = "capacity.at-limit";
const FULL_FLEET = "scale.fixed-fleet-saturated";
const STORM = "retry.storm";
const FAN_OUT = "fan-out.into-loaded-dependency";
const BREAKER = "circuit-breaker.would-be-tripping";

const asIs = (design: Design): Design => design;

const withOneReplicaEach = (design: Design): Design => ({
  ...design,
  nodes: design.nodes.map((node) => ({ ...node, replicas: 1, autoscale: undefined })),
});

const withBreakers = (design: Design): Design => ({
  ...design,
  edges: design.edges.map((edge) => ({
    ...edge,
    circuitBreaker: { errorRateThreshold: 0.5, openMs: 1000 },
    timeoutMs: 40,
  })),
});

const withLongNames = (design: Design): Design => ({
  ...design,
  nodes: design.nodes.map((node) => ({
    ...node,
    label: `${node.label ?? node.id} for customer notification preferences`,
  })),
});

/** The starter with no timeout on a call: the fixes of a full node need a wait that nothing limits. */
const withoutTimeouts = (design: Design): Design => ({
  ...design,
  edges: design.edges.map(({ timeoutMs, ...edge }) => edge),
});

const starterAt = (starterId: string, trafficFactor: number, change = asIs) => {
  const scenario = scenarios.get(starterId);
  if (!scenario) throw new Error(`the registry should carry ${starterId}`);
  const design = change(
    withoutTimeouts({ ...buildScenarioStarterDesign(scenario), scenarioId: undefined }),
  );
  const scene: CanvasScene = {
    name: "design",
    design: { id: "story-design", design, workload: scenario.workload },
  };
  return [canvasHarness({ scene, trafficFactor, className: "p-4" })];
};

/** The arrows of both lists are under each other, and each new value starts next to its arrow. */
const expectOneColumnOfArrows = async (): Promise<void> => {
  await waitFor(() => {
    const lines = [...document.querySelectorAll("[data-slot=fix-line]")];
    const arrowLefts = lines.map((line) => line.querySelector("svg")?.getBoundingClientRect().left);
    const valueLefts = lines.map((line) => line.lastElementChild?.getBoundingClientRect().left);
    expect(lines.length).toBeGreaterThan(1);
    expect(new Set(arrowLefts).size).toBe(1);
    expect(new Set(valueLefts).size).toBe(1);
  });
};

/** Unopened: the offer, which is all an issue shows until you ask. */
export const Offered: Story = {
  args: { ruleId: RETRY },
  decorators: starterAt("checkout.fan-out", 1),
  play: () => undefined,
};

export const TwoEdges: Story = {
  args: { ruleId: RETRY },
  decorators: starterAt("checkout.fan-out", 1),
};

/** At 8×, the timeouts do not fire, so no figure moves, and the board still fails at its limit. */
export const NoFigureMoves: Story = {
  args: { ruleId: RETRY, trafficFactor: 8 },
  decorators: starterAt("checkout.fan-out", 8),
  play: async (context) => {
    await meta.play(context);
    await expect(screen.getByText(/No figure changes at this traffic/)).toBeVisible();
    await expect(screen.getByRole("button", { name: "Order ledger" })).toBeVisible();
  },
};

export const OneEdgeThatHelps: Story = {
  args: { ruleId: FAN_OUT, trafficFactor: 8 },
  decorators: starterAt("checkout.fan-out", 8, withBreakers),
};

export const ThreeNodes: Story = {
  args: { ruleId: ONE_REPLICA },
  decorators: starterAt("checkout.fan-out", 1, withOneReplicaEach),
};

export const TwoSettingsOnOneNode: Story = {
  args: { ruleId: FULL_TARGET, trafficFactor: 8 },
  decorators: starterAt("ingest.write-path", 8),
  play: async (context) => {
    await meta.play(context);
    await expectOneColumnOfArrows();
  },
};

export const LongNames: Story = {
  args: { ruleId: RETRY },
  decorators: starterAt("checkout.fan-out", 1, withLongNames),
  play: async (context) => {
    await meta.play(context);
    await expectOneColumnOfArrows();
    const dialog = screen.getByRole("dialog");
    await expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth);
  },
};

/** The fix helps, and the issue moves to the next node. */
export const TheNextNodeIsFull: Story = {
  args: { ruleId: FULL_FLEET, trafficFactor: 4 },
  decorators: starterAt("feed.read-path", 4, withOneReplicaEach),
};

export const MoreThanOneNodeIsFull: Story = {
  args: { ruleId: FULL_FLEET, trafficFactor: 8 },
  decorators: starterAt("feed.read-path", 8, withOneReplicaEach),
};

/** The fix clears its issue, and the node that it makes larger is still too small. */
export const TheSameNodeIsStillFull: Story = {
  args: { ruleId: ONE_REPLICA, trafficFactor: 4 },
  decorators: starterAt("ingest.write-path", 4),
};

export const ItAddsAnIssue: Story = {
  args: { ruleId: FULL_FLEET, trafficFactor: 4 },
  decorators: starterAt("timeline.fan-out", 4),
};

export const ItServesLess: Story = {
  args: { ruleId: FULL_FLEET, trafficFactor: 4 },
  decorators: starterAt("checkout.fan-out", 4, withOneReplicaEach),
};

/** A timeout from today's wait, with no margin, holds today and fails calls at a busier hour. */
export const ItServesLessWhenTrafficGrows: Story = {
  args: {
    ruleId: RETRY,
    adjust: (rule) => ({
      ...rule,
      fix: {
        kind: "change",
        field: "timeoutMs",
        valueFrom: { kind: "callerWait", trafficFactor: 1, percentile: "p99", marginFactor: 1 },
      },
    }),
  },
  decorators: starterAt("checkout.fan-out", 1),
  play: async (context) => {
    await meta.play(context);
    const readApplyBox = () =>
      screen.getByRole("button", { name: /^Apply/ }).getBoundingClientRect();
    const before = readApplyBox();
    await screen.findByText("Serves less when traffic grows", undefined, AFTER_THE_SOLVE);
    await waitFor(() => {
      const after = readApplyBox();
      expect(Math.abs(after.top - before.top)).toBeLessThan(1);
      expect(Math.abs(after.left - before.left)).toBeLessThan(1);
      expect(after.width).toBe(before.width);
    });
  },
};

/** No number of replicas helps a store where each copy takes every write. */
export const NoReplicasHelp: Story = {
  args: { ruleId: STORM, trafficFactor: 12 },
  decorators: starterAt("checkout.fan-out", 12),
};

export const TheTimeoutIsTooShort: Story = {
  args: { ruleId: BREAKER },
  decorators: starterAt("checkout.fan-out", 1, withBreakers),
};
