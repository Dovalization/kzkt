import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { solveWithRetryStorm } from "kzkt/simulation/solver";
import { expect } from "storybook/test";

import { getMeterReading } from "@/board/node-figures";
import { Board } from "@/components/canvas/board";
import { BottomPanelProvider } from "@/components/canvas/bottom-panel";
import { components, registryVersion } from "@/components/canvas/registry";
import { buildRenderableNodes } from "@/render/graph-layer";

import { boardHost, canvasHarness } from "./harness";

import type { CanvasScene } from "@/app/scenes";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { ReactNode } from "react";

/**
 * The reading beside a card's meter, on the starter where it used to disagree with the bar.
 *
 * Posts in `feed.read-path` keys its data unevenly, so one shard takes more than its share and
 * the store gives way below the capacity of its replicas. The fill counts that. The reading
 * said `14k / 24k rps` beside a full bar, which read as room to spare. It says the capacity the
 * fill is drawn against now.
 */
const FEED_SCENARIO_ID = "feed.read-path";
const TRAFFIC_FACTOR = 16;
const CHECKOUT_SCENARIO_ID = "checkout.fan-out";

const scenarioOf = (scenarioId: string) => {
  const scenario = buildScenarioRegistry().get(scenarioId);
  if (!scenario) throw new Error(`the corpus should carry \`${scenarioId}\``);
  return scenario;
};

const sceneOf = (scenarioId: string): CanvasScene => {
  const scenario = scenarioOf(scenarioId);
  return {
    name: "design",
    design: {
      id: `story-${scenarioId}`,
      design: { ...buildScenarioStarterDesign(scenario), scenarioId: undefined },
      workload: scenario.workload,
    },
  };
};

const solveNode = (scenarioId: string, trafficFactor: number, nodeId: string) => {
  const scenario = scenarioOf(scenarioId);
  const design = buildScenarioStarterDesign(scenario);
  const solution = solveWithRetryStorm(
    { design, workload: scenario.workload, trafficFactor, registryVersion },
    { components },
  );
  const renderable = buildRenderableNodes(design, components, solution).find(
    (candidate) => candidate.id === nodeId,
  );
  if (!renderable?.state) throw new Error(`${scenarioId} should carry a solved node \`${nodeId}\``);
  return { state: renderable.state, nominalRps: renderable.nominalRps };
};

const meta = {
  title: "Canvas/MeterReading",
  component: Board,
  decorators: [
    (Story: () => ReactNode) => <BottomPanelProvider>{Story()}</BottomPanelProvider>,
    boardHost("h-[560px] w-[900px]"),
  ],
} satisfies Meta<typeof Board>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Posts at 16 times its traffic: a full bar, and a reading that agrees with it. */
export const SkewedStoreAtSixteenTimes: Story = {
  decorators: [canvasHarness({ scene: sceneOf(FEED_SCENARIO_ID), trafficFactor: TRAFFIC_FACTOR })],
  play: async () => {
    const posts = solveNode(FEED_SCENARIO_ID, TRAFFIC_FACTOR, "posts");

    await expect(posts.state.skewPenalty).toBeGreaterThan(1.5);
    await expect(posts.state.utilisation).toBeCloseTo(1, 1);
    await expect(getMeterReading(posts.state, posts.nominalRps)).toBe("14k / 14k rps");
  },
};

/**
 * Order ledger in `checkout.fan-out` at eight times its traffic: a store that charges its writes.
 * Each write costs four reads there, so 2.5k offered fills 105% of a bar whose capacity is 8.0k
 * in reads. The reading said `2.5k / 8.0k rps` beside a full bar. It says the rate the store takes
 * at today's mix now.
 */
export const WriteChargedStoreAtEightTimes: Story = {
  decorators: [canvasHarness({ scene: sceneOf(CHECKOUT_SCENARIO_ID), trafficFactor: 8 })],
  play: async () => {
    const ledger = solveNode(CHECKOUT_SCENARIO_ID, 8, "ledger");

    await expect(ledger.state.status).toBe("saturated");
    await expect(ledger.state.utilisation).toBeCloseTo(1.05, 2);
    await expect(getMeterReading(ledger.state, ledger.nominalRps)).toBe("≈2.5k / 2.3k rps");
  },
};
