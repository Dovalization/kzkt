import { useState } from "react";

import { expect, screen } from "storybook/test";

import { FieldSelect } from "@/components/canvas/inspector/field-select";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The dropdown field, and the one prop that decides whether it reads correctly
 * when closed.
 *
 * `items` on the root is what `SelectValue` looks a label up in. Without it the
 * closed trigger shows the raw value — `"async"` rather than "Asynchronous —
 * outside the caller's budget" — which is why `FieldSelect` always passes it
 * and why a story that omits it looks subtly wrong rather than broken.
 */
const meta = {
  title: "UI/Select",
  component: SelectTrigger,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="w-80">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SelectTrigger>;

export default meta;

type Story = StoryObj<typeof meta>;

const MODES = {
  sync: "Synchronous — the caller waits",
  async: "Asynchronous — the caller does not wait",
};

function ModeSelect({ size }: { size?: "sm" | "default" }) {
  const [value, setValue] = useState("sync");

  return (
    <Select items={MODES} value={value} onValueChange={(next) => setValue(String(next))}>
      <SelectTrigger className="w-full" aria-label="Mode" {...(size && { size })}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {Object.entries(MODES).map(([key, label]) => (
          <SelectItem key={key} value={key}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export const Default: Story = { render: () => <ModeSelect /> };

export const Sizes: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      <ModeSelect size="sm" />
      <ModeSelect size="default" />
    </div>
  ),
};

const LINES = [
  { value: "none", label: "None", help: "A failure stays a failure." },
  {
    value: "stale-cache",
    label: "Stale cache",
    help: "A failure becomes a response with old data.",
    caveat: "Not counted: how old the data is.",
  },
];

/** An option whose name does not say what it does has a line, and a quieter one for a limit. */
export const WithLines: Story = {
  render: () => (
    <FieldSelect ariaLabel="Fallback" value="none" options={LINES} onValueChange={() => {}} />
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("combobox"));

    const option = await screen.findByRole("option", { name: "Stale cache" });
    await expect(option).toHaveAccessibleDescription(
      "A failure becomes a response with old data. Not counted: how old the data is.",
    );
  },
};

/** Without `items`, so the closed trigger shows the value rather than its label. */
export const WithoutItems: Story = {
  render: () => (
    <Select defaultValue="async">
      <SelectTrigger className="w-full" aria-label="Mode">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="sync">Synchronous</SelectItem>
        <SelectItem value="async">Asynchronous</SelectItem>
      </SelectContent>
    </Select>
  ),
};
