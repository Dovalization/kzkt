import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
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

const feedScenario = () => {
  const scenario = buildScenarioRegistry().get(FEED_SCENARIO_ID);
  if (!scenario) throw new Error(`the corpus should carry \`${FEED_SCENARIO_ID}\``);
  return scenario;
};

const feedScene = (): CanvasScene => {
  const scenario = feedScenario();
  return {
    name: "design",
    design: {
      id: "story-feed",
      design: { ...buildScenarioStarterDesign(scenario), scenarioId: undefined },
      workload: scenario.workload,
    },
  };
};

const meta = {
  title: "Canvas/MeterReading",
  component: Board,
  decorators: [
    (Story: () => ReactNode) => <BottomPanelProvider>{Story()}</BottomPanelProvider>,
    boardHost("h-[560px] w-[900px]"),
    canvasHarness({ scene: feedScene(), trafficFactor: TRAFFIC_FACTOR }),
  ],
} satisfies Meta<typeof Board>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Posts at 16 times its traffic: a full bar, and a reading that agrees with it. */
export const SkewedStoreAtSixteenTimes: Story = {
  play: async () => {
    const scenario = feedScenario();
    const design = buildScenarioStarterDesign(scenario);
    const solution = solve(
      { design, workload: scenario.workload, trafficFactor: TRAFFIC_FACTOR, registryVersion },
      { components },
    );
    const posts = buildRenderableNodes(design, components, solution).find(
      (renderable) => renderable.id === "posts",
    );
    if (!posts?.state) throw new Error("feed.read-path should carry a solved node `posts`");

    await expect(posts.state.skewPenalty).toBeGreaterThan(1.5);
    await expect(posts.state.utilisation).toBeCloseTo(1, 1);
    await expect(getMeterReading(posts.state, posts.nominalRps)).toBe("14k / 14k rps");
  },
};
