import { expect, within } from "storybook/test";

import { IssueExplanation } from "@/components/canvas/issue-explanation";
import { FromTo } from "@/components/ui/arrow-to";
import { Button } from "@/components/ui/button";
import { PanelCard } from "@/components/ui/panel";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The explanation of an issue, with the shorter text of `retry.without-timeout`. The rule files
 * still hold one `explain`, so the two texts are given here.
 */
const meta = {
  title: "Canvas/IssueExplanation",
  component: IssueExplanation,
  decorators: [
    (Story) => (
      <PanelCard>
        <Story />
      </PanelCard>
    ),
  ],
} satisfies Meta<typeof IssueExplanation>;

export default meta;

type Story = StoryObj<typeof meta>;

const PLACE = (
  <span className="underline decoration-dotted underline-offset-4">
    <FromTo from="Payments" to="Payment provider" />
  </span>
);

export const WithAFix: Story = {
  args: {
    severity: "error",
    title: "Retries with no timeout",
    message:
      "This edge retries and has no timeout, so each attempt can wait as long as the slowest response takes.",
    place: PLACE,
    whyItMatters:
      "When the target gets slow, the caller keeps its connections open longer and opens more of them.",
    howToFix:
      "Set a timeout. The suggested one never cuts off a call that would succeed, up to 8× today's traffic. A tighter one gives up sooner, but fails more calls.",
    fix: (
      <Button variant="outline" size="sm">
        Preview fix
      </Button>
    ),
  },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    await expect(panel.getByRole("heading", { name: "Why it matters" })).toBeVisible();
    await expect(panel.getByRole("heading", { name: "How to fix it" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Preview fix" })).toBeVisible();
  },
};

export const WarningWithNoFix: Story = {
  args: {
    severity: "warn",
    title: "Thread pool full, utilisation low",
    message: "Every thread waits on a call, so it refuses requests while it still has capacity.",
    place: <span className="underline decoration-dotted underline-offset-4">Checkout API</span>,
    whyItMatters: "Its utilisation looks low, so it does not look like the node to fix.",
    howToFix: "Read the node it waits on. Give that node room first, then add threads here.",
  },
};
