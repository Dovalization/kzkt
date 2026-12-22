import { expect, screen } from "storybook/test";

import { InspectorToggle } from "@/components/canvas/inspector-toggle";
import { Sidebar, SidebarContent, SidebarProvider } from "@/components/ui/sidebar";

import { canvasHarness, NODE } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { ReactNode } from "react";

/**
 * The tab that opens and closes the inspector.
 *
 * It lives INSIDE the panel so it travels with it and inherits its transition,
 * and it is offset outside the panel's left edge so that when the panel slides
 * off-canvas the tab stops at the board's edge instead of leaving with it.
 * That is why the two offsets differ — one number cannot be right in both
 * positions.
 *
 * `SidebarTrigger` is the same two lines against the same hook, but it draws a
 * left-facing panel icon and is styled for a header slot; an inspector on the
 * right needs the mirror image.
 */
const meta = {
  title: "Canvas/InspectorToggle",
  component: InspectorToggle,
  tags: ["autodocs"],
} satisfies Meta<typeof InspectorToggle>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * A real `Sidebar`, not a bare button.
 *
 * `useSidebar` throws outside a `SidebarProvider`, and the collapsed offset is
 * driven by `group-data-[collapsible=offcanvas]` on the panel — so a story
 * without the panel around it would show one of the two positions and silently
 * misrepresent the other.
 */
const inPanel = (defaultOpen: boolean) => {
  const InPanel = (Story: () => ReactNode) => (
    <SidebarProvider defaultOpen={defaultOpen}>
      <div className="relative h-[320px] w-full overflow-hidden rounded-lg border border-border bg-card/40">
        <Sidebar
          variant="floating"
          collapsible="offcanvas"
          side="right"
          className="absolute h-full"
        >
          <SidebarContent>
            <Story />
          </SidebarContent>
        </Sidebar>
      </div>
    </SidebarProvider>
  );

  return InPanel;
};

const withSelectedNode = canvasHarness({ nodeId: NODE.orders });

/** Open: the tab sits beside the panel. */
export const Open: Story = { decorators: [inPanel(true), withSelectedNode] };

/** Closed: the panel is gone and the tab has stopped at the board's edge. */
export const Closed: Story = { decorators: [inPanel(false), withSelectedNode] };

/**
 * Nothing selected: the tab is dimmed, does nothing, and has no tooltip. A screen reader gets the
 * reason as its description, and the tab keeps the focus order.
 */
export const NothingToShow: Story = {
  decorators: [inPanel(false), canvasHarness()],
  play: async ({ canvas, userEvent }) => {
    const toggle = canvas.getByRole("button", { name: "Show the inspector" });
    await expect(toggle).toHaveAttribute("aria-disabled", "true");
    await expect(toggle).toHaveAccessibleDescription("Select something to show its inspector");

    await userEvent.hover(toggle);
    await expect(screen.queryByRole("tooltip")).toBeNull();
    await expect(getComputedStyle(toggle).cursor).toBe("not-allowed");
  },
};
