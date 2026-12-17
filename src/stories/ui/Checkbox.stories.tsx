import { Checkbox } from "@/components/ui/checkbox";
import { SectionHeading } from "@/components/ui/section-heading";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * A box, and the four states it can be in.
 *
 * `indeterminate` is deliberately absent from the matrix: the component draws
 * the same check for it as for `checked`, so a tile showing it would claim a
 * distinction the UI does not make. Worth knowing before reaching for it.
 */
const meta = {
  title: "UI/Checkbox",
  component: Checkbox,
  tags: ["autodocs"],
} satisfies Meta<typeof Checkbox>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Labelled, because an unlabelled checkbox is a story artefact rather than a state. */
export const Default: Story = { args: { "aria-label": "Carries writes" } };

export const States: Story = {
  render: () => (
    <div className="flex flex-col gap-3 text-sm">
      <label className="flex items-center gap-2">
        <Checkbox /> Unchecked
      </label>
      <label className="flex items-center gap-2">
        <Checkbox defaultChecked /> Checked
      </label>
      <label className="flex items-center gap-2 opacity-70">
        <Checkbox disabled /> Disabled
      </label>
      <label className="flex items-center gap-2">
        <Checkbox defaultChecked disabled /> Disabled, checked
      </label>
      <label className="flex items-center gap-2">
        <Checkbox aria-invalid /> Invalid
      </label>
    </div>
  ),
};

/** How an edge says which segments it carries. */
export const CarriedSegments: Story = {
  render: () => (
    <div className="flex w-64 flex-col gap-2">
      <SectionHeading as="span">Carries</SectionHeading>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox defaultChecked /> Browse
      </label>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox defaultChecked /> Checkout
      </label>
    </div>
  ),
};
