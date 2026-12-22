import { expect, userEvent, waitFor, within } from "storybook/test";

import { InspectorSheetButton } from "@/components/canvas/inspector-sheet-button";
import { NarrowScreenNotice } from "@/components/canvas/narrow-screen-notice";
import { SidebarProvider, useSidebar } from "@/components/ui/sidebar";
import { Toaster } from "@/components/ui/toast";

import { canvasHarness, NODE } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

const DISMISSED_KEY = "kzkt.notice.narrowScreenDismissed";

/**
 * What a screen narrower than 1,024 px gets: a notice in a toast, and below 768 px a button that
 * opens the inspector. `canvas.tsx` holds the breakpoints, so these stories show the parts at any
 * width. The journey `t1` checks that each one appears at 800 px and at 390 px.
 *
 * Closed once, the notice stays closed in this browser.
 */
const meta = {
  title: "Canvas/NarrowScreen",
  component: NarrowScreenNotice,
  args: { isShown: true },
  beforeEach: () => {
    localStorage.removeItem(DISMISSED_KEY);
  },
  render: (args) => (
    <>
      <NarrowScreenNotice {...args} />
      <Toaster />
    </>
  ),
} satisfies Meta<typeof NarrowScreenNotice>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Closing the toast takes the notice away, and this browser remembers it. */
export const Notice: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const notice = await page.findByRole("dialog");
    await expect(notice).toHaveTextContent(/1,024 px wide or more/);

    // The close control joins the accessibility tree once the toast is hovered or focused.
    await userEvent.hover(notice);
    await userEvent.click(await within(notice).findByRole("button", { name: "Close toast" }));

    await waitFor(() => expect(page.queryByRole("dialog")).toBeNull());
    await expect(localStorage.getItem(DISMISSED_KEY)).toBe("true");
  },
};

function SheetState() {
  const { openMobile } = useSidebar();
  return <p>{openMobile ? "The sheet is open" : "The sheet is shut"}</p>;
}

const sheetAndButton = () => (
  <SidebarProvider>
    <InspectorSheetButton />
    <SheetState />
  </SidebarProvider>
);

/** The button asks the sheet to open, which no selection does on a narrow screen. */
export const InspectorButton: Story = {
  render: sheetAndButton,
  decorators: [canvasHarness({ nodeId: NODE.orders })],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("The sheet is shut")).toBeVisible();

    await userEvent.click(canvas.getByRole("button", { name: "Open the inspector" }));

    await expect(canvas.getByText("The sheet is open")).toBeVisible();
  },
};

/** With nothing selected, the button is dimmed, has no tooltip, and the sheet stays shut. */
export const InspectorButtonWithNothingSelected: Story = {
  render: sheetAndButton,
  decorators: [canvasHarness()],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole("button", { name: "Open the inspector" });
    await expect(button).toHaveAttribute("aria-disabled", "true");
    await expect(button).toHaveAccessibleDescription("Select something to show its inspector");
    await expect(button).not.toHaveAttribute("title");

    await userEvent.click(button);

    await expect(canvas.getByText("The sheet is shut")).toBeVisible();
  },
};
