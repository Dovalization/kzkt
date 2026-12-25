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
 * the field's description for a screen reader, and it hides while a placeholder shows. Then the
 * field keeps no room for it, so a long placeholder is not cut.
 *
 * A word in a unit, such as "base", is sans. A sign and a unit's symbol, such as "%" or "ms", are mono.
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
        placeholder="None"
        unit="ms"
        className="font-mono"
      />
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("spinbutton", { name: "Service time" }),
    ).toHaveAccessibleDescription("ms");

    const timeout = canvas.getByRole("spinbutton", { name: "Timeout" });
    await expect(getComputedStyle(timeout).paddingRight).toBe("10px");

    const fontOf = (text: string) => {
      const [first] = canvas.getAllByText(text);
      if (!first) throw new Error(`no ${text}`);
      return getComputedStyle(first).fontFamily;
    };
    await expect(fontOf("base")).not.toBe(fontOf("ms"));
    await expect(fontOf("%")).toBe(fontOf("ms"));
  },
};

/**
 * A placeholder that is a figure keeps the unit beside it, as "Scales to hold" does: "70" and
 * "% utilisation". The figure is mono and the word is sans, with the placeholder shown or not.
 */
export const UnitKeptWithAFigurePlaceholder: Story = {
  render: () => (
    <Input
      aria-label="Scales to hold"
      inputMode="numeric"
      placeholder="70"
      unit="% utilisation"
      isUnitShownWithPlaceholder
      className="font-mono"
    />
  ),
  play: async ({ canvas }) => {
    const word = canvas.getByText("utilisation");
    await expect(word).toBeVisible();
    await expect(getComputedStyle(word).fontFamily).not.toBe(
      getComputedStyle(canvas.getByText("%")).fontFamily,
    );
  },
};
