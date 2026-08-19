import { Textarea } from "@/components/ui/textarea";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The multi-line field, and `Input`'s recipe on it.
 *
 * It exists because two places had written their own — a text param in the
 * inspector and the manifest paste on the import page — and neither had
 * `disabled` or `aria-invalid`, which is the pair a form relies on the field to
 * draw for it. `Mono` is the import page's shape: the face is the call site's
 * to choose, the box is not.
 */
const meta = {
  title: "UI/Textarea",
  component: Textarea,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="w-80">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Textarea>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { placeholder: "What this service is for", "aria-label": "Notes", rows: 3 },
};

export const States: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      <Textarea aria-label="Empty" placeholder="Empty, with a placeholder" rows={2} />
      <Textarea aria-label="Filled" defaultValue="Fans out to search and pricing." rows={2} />
      <Textarea aria-label="Disabled" defaultValue="Cannot be edited" rows={2} disabled />
      <Textarea aria-label="Invalid" defaultValue="{ not: yaml" rows={2} aria-invalid />
    </div>
  ),
};

/** The import page's field: a monospaced face on the same box. */
export const Mono: Story = {
  render: () => (
    <Textarea
      aria-label="Manifest"
      className="h-40 font-mono"
      defaultValue={"apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: checkout"}
    />
  ),
};
