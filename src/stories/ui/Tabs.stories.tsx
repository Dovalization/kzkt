import { expect } from "storybook/test";

import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * One tab component for the frame: the bottom panel's Issues and History, and the import's sources.
 * An arrow key moves the focus and Enter or Space chooses.
 */
const meta = {
  title: "UI/Tabs",
  component: Tabs,
  tags: ["autodocs"],
} satisfies Meta<typeof Tabs>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <Tabs defaultValue="issues" className="w-96">
      <TabsList aria-label="Panels" className="border-b border-border">
        <TabsTab value="issues">Issues</TabsTab>
        <TabsTab value="history">History</TabsTab>
      </TabsList>
      <TabsPanel value="issues" className="p-3 text-sm">
        Nothing to report.
      </TabsPanel>
      <TabsPanel value="history" className="p-3 text-sm">
        No commits yet.
      </TabsPanel>
    </Tabs>
  ),
  play: async ({ canvas, userEvent }) => {
    canvas.getByRole("tab", { name: "Issues" }).focus();
    await userEvent.keyboard("{ArrowRight}{Enter}");
    await expect(canvas.getByRole("tab", { name: "History" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(canvas.getByRole("tabpanel", { name: "History" })).toHaveTextContent(
      "No commits yet.",
    );
  },
};
