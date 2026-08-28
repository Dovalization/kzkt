import { HeadroomPanel, useHeadroom } from "@/components/canvas/headroom";

import { canvasHarness, designScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * How much more traffic this design has in it, and what runs out first.
 *
 * It lives on the traffic control now, because a breaking point is a position
 * on the slider rather than a number to print beside it — `TRAFFIC_LADDER` tops
 * out at exactly the slider's own maximum. `TrafficControl.stories.tsx` is
 * where that pairing is shown; this is the panel underneath, on its own.
 *
 * Still behind a button, and the reason is not cost — the whole nine-rung
 * ladder is about three milliseconds. It is the pull half of "advisory must not
 * nag": the rules volunteer what they noticed, this answers when asked.
 */
function HeadroomStory() {
  const headroom = useHeadroom();

  // No popover to dismiss in a story, so playing has nothing to get out of the
  // way of.
  return <HeadroomPanel headroom={headroom} sliderStep={0.25} onPlay={() => undefined} />;
}

const meta = {
  title: "Canvas/Headroom",
  component: HeadroomStory,
  tags: ["autodocs"],
  decorators: [
    canvasHarness({
      scene: designScene(),
      className: "w-96 border border-border bg-card p-4",
    }),
  ],
} satisfies Meta<typeof HeadroomStory>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Unasked, which is how it sits until somebody wants the answer. */
export const Unasked: Story = {};

/**
 * Asked. Every figure comes from the same pure `solve()` the board uses, run at
 * each rung — and the nodes that never give way are listed too, which the
 * answer itself omits. A full quiet bar is the background the short bright ones
 * read against, so nothing is buried by saying so.
 */
export const Answered: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /what breaks first/i }));
  },
};
