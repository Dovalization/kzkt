import { expect, userEvent, waitFor } from "storybook/test";

import { StatusSection } from "@/components/canvas/inspector/status-section";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/** The status of a node or an edge, as the top of the inspector draws it. */
const meta = {
  title: "Canvas/Inspector/StatusSection",
  component: StatusSection,
  decorators: [
    (Story) => (
      <div className="w-(--inspector-width) border border-border bg-card">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof StatusSection>;

export default meta;
type Story = StoryObj<typeof meta>;

const LONG_WAY_OUT = "refuses above its limits, and a great deal more arrives than it lets in";

/** A way out longer than its column is cut there, and a hover or a focus gives the whole of it. */
export const LongWayOutStopsAtTheCorner: Story = {
  args: {
    icon: <span />,
    word: "Rate limited",
    wayOut: LONG_WAY_OUT,
    corner: { figure: "5%", name: "Utilisation" },
    figures: [],
  },
  play: async ({ canvasElement }) => {
    const wayOut = canvasElement.querySelector<HTMLElement>("[data-slot=status-way-out]");
    const cornerName = canvasElement.querySelector<HTMLElement>("[data-slot=status-corner-name]");
    const text = wayOut?.querySelector<HTMLElement>("span");
    if (!wayOut || !cornerName || !text) throw new Error("the section should have its two lines");

    await expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(
      cornerName.getBoundingClientRect().left,
    );
    await expect(text.scrollWidth).toBeGreaterThan(text.clientWidth);

    await userEvent.hover(text);
    const panel = await waitFor(() => {
      const open = document.querySelector("[data-slot=tooltip-content]");
      if (!open) throw new Error("the cut way out should open its whole text");
      return open;
    });
    await expect(panel).toHaveTextContent(LONG_WAY_OUT);

    await userEvent.unhover(text);
    await waitFor(() => expect(document.querySelector("[data-slot=tooltip-content]")).toBeNull());
    await userEvent.tab();
    await expect(text).toHaveFocus();
    await waitFor(() =>
      expect(document.querySelector("[data-slot=tooltip-content]")).toHaveTextContent(LONG_WAY_OUT),
    );
  },
};

/** A way out that fits takes no focus: there is nothing more to give. */
export const ShortWayOutTakesNoFocus: Story = {
  args: { ...LongWayOutStopsAtTheCorner.args, wayOut: "refuses above its limits" },
  play: async ({ canvasElement }) => {
    const text = canvasElement.querySelector<HTMLElement>("[data-slot=status-way-out] span");
    await expect(text).not.toHaveAttribute("tabindex");
  },
};
