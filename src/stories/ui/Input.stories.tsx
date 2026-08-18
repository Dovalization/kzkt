import { Input } from "@/components/ui/input";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * One text field, and the states it can be in.
 *
 * No variants — the whole vocabulary is native attributes, which is why the
 * story is a states matrix rather than a variant row. `aria-invalid` is the one
 * worth knowing: the ring turns destructive from the attribute alone, so a form
 * never has to colour anything itself.
 */
const meta = {
  title: "UI/Input",
  component: Input,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="w-80">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Input>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { placeholder: "Name this design", "aria-label": "Design name" },
};

export const States: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      <Input aria-label="Empty" placeholder="Empty, with a placeholder" />
      <Input aria-label="Filled" defaultValue="Checkout write path" />
      <Input aria-label="Disabled" defaultValue="Cannot be edited" disabled />
      <Input aria-label="Invalid" defaultValue="not-an-email" aria-invalid />
      <Input aria-label="File" type="file" />
    </div>
  ),
};

/** A number with a unit beside it, the shape every capacity field in the inspector takes. */
export const WithAUnit: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <Input
        aria-label="Service time"
        type="number"
        defaultValue={12}
        className="w-24 text-right font-mono"
      />
      <span className="text-sm text-muted-foreground">ms</span>
    </div>
  ),
};
