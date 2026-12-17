import { expect, userEvent, within } from "storybook/test";

import { InspectorSheetButton } from "@/components/canvas/inspector-sheet-button";
import { NarrowScreenNotice } from "@/components/canvas/narrow-screen-notice";
import { SidebarProvider, useSidebar } from "@/components/ui/sidebar";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * What a screen narrower than 1,024 px gets: a notice under the header, and below 768 px a button
 * that opens the inspector. `canvas.tsx` holds the breakpoints, so these stories show the parts at
 * any width. The journey `t1` checks that each one appears at 800 px and at 390 px.
 *
 * The notice lasts for the tab. A reload brings it back.
 */
const meta = {
  title: "Canvas/NarrowScreen",
  component: NarrowScreenNotice,
} satisfies Meta<typeof NarrowScreenNotice>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Dismiss takes the notice away. */
export const Notice: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("note")).toHaveTextContent(/1,024 px wide or more/);

    await userEvent.click(canvas.getByRole("button", { name: "Dismiss" }));

    await expect(canvas.queryByRole("note")).toBeNull();
  },
};

function SheetState() {
  const { openMobile } = useSidebar();
  return <p>{openMobile ? "The sheet is open" : "The sheet is shut"}</p>;
}

/** The button asks the sheet to open, which no selection does on a narrow screen. */
export const InspectorButton: Story = {
  render: () => (
    <SidebarProvider>
      <InspectorSheetButton />
      <SheetState />
    </SidebarProvider>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("The sheet is shut")).toBeVisible();

    await userEvent.click(canvas.getByRole("button", { name: "Open the inspector" }));

    await expect(canvas.getByText("The sheet is open")).toBeVisible();
  },
};
