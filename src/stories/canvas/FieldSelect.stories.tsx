import { useState } from "react";

import { fn } from "storybook/test";

import { FieldSelect } from "@/components/canvas/inspector/field-select";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * One shape for every select in the inspector.
 *
 * It exists so a mode, a source and a consistency setting all read as the same
 * kind of control — and so the label lookup that makes a CLOSED select readable
 * is done once. Base UI's `Select` shows the raw value unless the root is told
 * the label for it, which is the trap `UI/Select` documents; this component
 * derives that map from `options` so no call site can forget.
 */
const meta = {
  title: "Canvas/Inspector/FieldSelect",
  component: FieldSelect,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="w-[320px]">
        <Story />
      </div>
    ),
  ],
  args: { onValueChange: fn() },
} satisfies Meta<typeof FieldSelect>;

export default meta;

type Story = StoryObj<typeof meta>;

const MODE = [
  { value: "sync", label: "Synchronous — the caller waits" },
  { value: "async", label: "Asynchronous — outside the caller's budget" },
];

export const Default: Story = {
  args: { value: "sync", options: MODE, ariaLabel: "Mode" },
};

/** The other value, so the closed trigger is shown reading a second label. */
export const Async: Story = {
  args: { value: "async", options: MODE, ariaLabel: "Mode" },
};

/** A real component rather than a closure, so the hook has somewhere to live. */
function DrivenFieldSelect() {
  const [value, setValue] = useState("sync");
  return <FieldSelect value={value} options={MODE} onValueChange={setValue} ariaLabel="Mode" />;
}

/** Driven, so the closed trigger proves it shows the LABEL rather than the value. */
export const Interactive: Story = {
  args: { value: "sync", options: MODE, ariaLabel: "Mode" },
  render: () => <DrivenFieldSelect />,
};
