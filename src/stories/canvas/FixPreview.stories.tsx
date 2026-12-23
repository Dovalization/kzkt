import { hasChangeFix } from "kzkt/registry/rule";

import { FixPreview } from "@/components/canvas/fix-preview";
import { rules } from "@/components/canvas/registry";

import { canvasHarness, designScene, findingsAt } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { ChangeRule } from "kzkt/registry/rule";
import type { Finding } from "kzkt/simulation/output";

/**
 * What a rule's fix would actually do, before you take it.
 *
 * A rule that can prove its fix offers to apply it — and the preview is the
 * proof: it re-solves the design with the change applied and shows the
 * difference, rather than asserting an improvement. A tool that said "this
 * will help" without showing the new numbers would be doing the one thing this
 * project refuses to do.
 *
 * The finding and its rule are real, taken from the corpus rules run over the
 * seeded design. A hand-written pair could name a fix the resolver cannot
 * compute, which is exactly the case the dialog has a second branch for.
 */
const meta = {
  title: "Canvas/FixPreview",
  component: FixPreview,
  tags: ["autodocs"],
  decorators: [canvasHarness({ scene: designScene(), className: "p-4" })],
} satisfies Meta<typeof FixPreview>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The first finding the corpus raises that actually carries a fix. */
const fixable = (trafficFactor: number): { finding: Finding; rule: ChangeRule } => {
  for (const finding of findingsAt(trafficFactor)) {
    const rule = rules.find((candidate) => candidate.id === finding.ruleId);
    if (rule && hasChangeFix(rule)) return { finding, rule };
  }
  throw new Error("the corpus should raise at least one finding whose rule declares a fix");
};

/** Unopened: the offer, which is all a findings row shows until you ask. */
export const Offered: Story = { args: fixable(1) };

/**
 * Opened, which is where the proof is — the same design re-solved with the fix
 * applied, beside what it does today.
 */
export const Previewed: Story = {
  args: fixable(1),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /preview fix/i }));
  },
};

/** Under load, where the fix has more to change. */
export const UnderLoad: Story = {
  args: fixable(12),
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 12, className: "p-4" })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /preview fix/i }));
  },
};
