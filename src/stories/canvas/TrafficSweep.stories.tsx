import { expect, waitFor, within } from "storybook/test";

import { TrafficBar } from "@/components/canvas/traffic-bar";
import { TrafficStrip } from "@/components/canvas/traffic-strip";

import { canvasHarness, designScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * A run of the traffic moves nothing: each control and each figure of the traffic bar and of the
 * strip keeps its place in every frame, from 1× to 16× and back. The rate in the bar and the rate
 * beside the slider are the same in every frame.
 */
const meta = {
  title: "Canvas/TrafficSweep",
  component: TrafficStrip,
  render: () => (
    <>
      <TrafficBar />
      <TrafficStrip />
    </>
  ),
} satisfies Meta<typeof TrafficStrip>;

export default meta;

type Story = StoryObj<typeof meta>;

const WATCHED =
  "header.traffic-bar button, header.traffic-bar [data-figure], #traffic-strip button, #traffic-strip input, #traffic-strip [role=switch], #traffic-strip [data-figure]";
const SWEEP_TIMEOUT_MS = 15_000;
const LADDER_TIMEOUT_MS = 15_000;

const readPlaces = (canvasElement: HTMLElement): string =>
  [...canvasElement.querySelectorAll(WATCHED)]
    .map((element, index) => {
      // By its place in the page and not by its name, which says the traffic as it runs.
      const name = element.getAttribute("data-figure") ?? String(index);
      const { x, width } = element.getBoundingClientRect();
      return `${name} ${String(Math.round(x))} ${String(Math.round(width))}`;
    })
    .join("; ");

const runsWithNothingMoving = (width: number): Story => ({
  decorators: [
    canvasHarness({ scene: designScene() }),
    (Story) => (
      <div style={{ width }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    const strip = within(await canvas.findByRole("region", { name: "Traffic" }));
    await strip.findByRole("button", { name: /^[\d.]+×, where / }, { timeout: LADDER_TIMEOUT_MS });
    const atRest = readPlaces(canvasElement);

    await userEvent.click(strip.getByRole("button", { name: "Play the traffic from 1× to 16×" }));
    const seen = new Set<string>();
    const apart = new Set<string>();
    const watch = (): void => {
      seen.add(readPlaces(canvasElement));
      const [inBar, inStrip] = ["total", "rate"].map(
        (figure) => canvasElement.querySelector(`[data-figure="${figure}"]`)?.textContent,
      );
      if (inBar !== inStrip) apart.add(`${String(inBar)} beside ${String(inStrip)}`);
      if (strip.queryByRole("button", { name: "Stop" })) requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
    await waitFor(
      () => expect(strip.getByRole("button", { name: /^Play the traffic/ })).toBeVisible(),
      { timeout: SWEEP_TIMEOUT_MS },
    );

    await expect([...seen]).toEqual([atRest]);
    // The bar and the strip say one rate in every frame.
    await expect([...apart]).toEqual([]);
  },
});

export const WideNothingMoves: Story = runsWithNothingMoving(1720);
export const OneRowNothingMoves: Story = runsWithNothingMoving(1440);
export const NarrowNothingMoves: Story = runsWithNothingMoving(1280);
