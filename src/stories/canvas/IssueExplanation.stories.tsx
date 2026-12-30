import { expect, within } from "storybook/test";

import { SwitchIcon } from "@/components/canvas/ignore-controls";
import { IGNORE_ICON } from "@/components/canvas/ignore-icons";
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
    severity: "warn",
    title: "Retries with no timeout",
    message:
      "This call retries and has no timeout, so each attempt can wait as long as the slowest response takes.",
    place: PLACE,
    meaning:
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

    await expect(panel.getByRole("heading", { name: "What it means" })).toBeVisible();
    await expect(panel.getByRole("heading", { name: "How to fix it" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Preview fix" })).toBeVisible();
  },
};

export const WarningWithNoFix: Story = {
  args: {
    severity: "warn",
    title: "Thread pool full",
    message: "Every thread is busy or waits on a call, so the node refuses new requests.",
    place: <span className="underline decoration-dotted underline-offset-4">Checkout API</span>,
    meaning: "Its utilisation looks low, so it does not look like the node to fix.",
    howToFix: "Read the node it waits on. Give that node room first, then add threads here.",
  },
};

/** The config file made the rule an error. The line under the title says what the rule is. */
export const RaisedInTheConfigFile: Story = {
  args: {
    ...WithAFix.args,
    severity: "error",
    ruleSeverity: "warn",
  },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);

    await expect(panel.getByText(/^Raised from/)).toHaveTextContent(
      "Raised from a warning in kzkt.config.yaml",
    );
  },
};

/** The longest line, beside the press of the title bar, on one line at the width of the card. */
export const LoweredInTheConfigFile: Story = {
  args: {
    ...WarningWithNoFix.args,
    severity: "warn",
    ruleSeverity: "error",
    titleAction: <SwitchIcon icon={IGNORE_ICON} label="Ignore" tip="Ignore" onPress={() => {}} />,
  },
  play: async ({ canvasElement }) => {
    const line = within(canvasElement).getByText(/^Lowered from/);

    await expect(line).toHaveTextContent("Lowered from an error in kzkt.config.yaml");
    const lineHeight = Number.parseFloat(getComputedStyle(line).lineHeight);
    await expect(line.getBoundingClientRect().height).toBeLessThan(lineHeight * 1.5);
  },
};

/** A title that takes two lines keeps the icon and the press in the middle of the bar. */
export const ChangedWithALongTitle: Story = {
  args: {
    ...LoweredInTheConfigFile.args,
    severity: "info",
    ruleSeverity: "warn",
    title: "Data store too small without its cache in front of it",
  },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    const press = panel.getByRole("button", { name: "Ignore" });
    const bar = press.closest("[data-slot='panel-card-header']");
    if (bar === null) throw new Error("The press is not in a title bar");

    const barBox = bar.getBoundingClientRect();
    const pressBox = press.getBoundingClientRect();
    const barMiddle = barBox.top + barBox.height / 2;
    const pressMiddle = pressBox.top + pressBox.height / 2;
    await expect(Math.abs(barMiddle - pressMiddle)).toBeLessThan(1);
    await expect(panel.getByText(/^Lowered from/)).toHaveTextContent(
      "Lowered from a warning in kzkt.config.yaml",
    );
  },
};
