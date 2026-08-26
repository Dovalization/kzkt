import { Reading } from "@/components/canvas/inspector/reading";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * One labelled number, the way every panel in the inspector states one.
 *
 * Monospaced and right-aligned so a column of them lines up digit for digit —
 * which is the entire reason this is a shared component rather than a class
 * string copied around: a stack of readings that disagree about alignment reads
 * as unrelated facts instead of one measurement. The `Column` story is the one
 * that actually demonstrates that; a single reading cannot.
 *
 * `value` arrives pre-formatted, unit included. This decides layout, never
 * precision — a component that rounded would be a second place numbers get
 * decided.
 */
const meta = {
  title: "Canvas/Inspector/Reading",
  component: Reading,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="w-80">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Reading>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { label: "Offered", value: "3.6k rps" } };

export const Worse: Story = {
  args: { label: "Utilisation", value: "320%", isWorse: true },
};

/** The alignment this exists for — ragged labels, flush figures. */
export const Column: Story = {
  // Unread by `render`, but a story of a component with required props has to
  // satisfy them — Storybook types `args` against the component, not the render.
  args: { label: "Offered", value: "3.6k rps" },
  render: () => (
    <div className="flex flex-col gap-1">
      <Reading label="Offered" value="3.6k rps" />
      <Reading label="Served" value="2.9k rps" />
      <Reading label="Utilisation" value="320%" isWorse />
      <Reading label="P99" value="418 ms" isWorse />
      <Reading label="Queue depth" value="512" />
      <Reading label="Cost" value="18 units" />
    </div>
  ),
};
