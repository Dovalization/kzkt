import { expect } from "storybook/test";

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

/**
 * A number with its unit inside the field, the shape every figure in the inspector takes. The unit is
 * the field's description for a screen reader, and it hides while a placeholder shows.
 */
export const WithAUnit: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      <Input
        aria-label="Service time"
        type="number"
        defaultValue={12}
        unit="ms"
        className="font-mono"
      />
      <Input
        aria-label="Own error rate"
        type="number"
        defaultValue={0.05}
        unit="%"
        className="font-mono"
      />
      <Input
        aria-label="Retry budget"
        type="number"
        defaultValue={10}
        unit="% of base"
        className="font-mono"
      />
      <Input
        aria-label="Timeout"
        type="number"
        placeholder="none"
        unit="ms"
        className="font-mono"
      />
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("spinbutton", { name: "Service time" }),
    ).toHaveAccessibleDescription("ms");
  },
};
