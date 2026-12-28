import { Copy, Group, Layers2, MoreHorizontal, Replace, SendToBack, Trash2 } from "lucide-react";
import { expect, screen, waitFor } from "storybook/test";

import { ActionMenu } from "@/components/ui/action-menu";
import { Button } from "@/components/ui/button";

import type { ActionEntry } from "@/components/ui/action-menu";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Actions. An icon on every entry or on none, keys at the right, and the one action that deletes
 * last, behind a line, in red. A line under a name and a note at the bottom are optional.
 */
const meta = {
  title: "UI/ActionMenu",
  component: ActionMenu,
  tags: ["autodocs"],
  parameters: { layout: "padded" },
} satisfies Meta<typeof ActionMenu>;

export default meta;

type Story = StoryObj<typeof meta>;

const trigger = (
  <Button variant="ghost" size="icon" aria-label="More actions">
    <MoreHorizontal aria-hidden />
  </Button>
);

const NODE_ACTIONS: readonly (readonly ActionEntry[])[] = [
  [
    { name: "Change component…", icon: Replace },
    { name: "Duplicate", icon: Copy, keys: { shown: ["⌘", "D"], aria: "Meta+D Control+D" } },
    { name: "Bring to front", icon: Layers2, keys: { shown: ["]"], aria: "]" } },
    { name: "Send to back", icon: SendToBack, keys: { shown: ["["], aria: "[" } },
    {
      name: "Group",
      icon: Group,
      keys: { shown: ["⌘", "G"], aria: "Meta+G Control+G" },
      disabled: true,
    },
  ],
];

const DELETE: ActionEntry = {
  name: "Delete",
  icon: Trash2,
  keys: { shown: ["⌫"], aria: "Backspace" },
};

export const IconsKeysAndDelete: Story = {
  args: {
    trigger,
    groups: NODE_ACTIONS,
    destructive: DELETE,
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button"));
    const duplicate = await screen.findByRole("menuitem", { name: "Duplicate" });
    await expect(duplicate).toHaveAttribute("aria-keyshortcuts", "Meta+D Control+D");
    await expect(screen.getByRole("menuitem", { name: "Group" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    const items = screen.getAllByRole("menuitem");
    await expect(items.at(-1)).toHaveAccessibleName("Delete");

    await userEvent.keyboard("{ArrowDown}");
    const highlighted = await waitFor(() => {
      const entry = screen
        .getAllByRole("menuitem")
        .find((each) => each.hasAttribute("data-highlighted"));
      if (entry === undefined) throw new Error("no entry is highlighted");
      return entry;
    });
    await expect(getComputedStyle(highlighted).boxShadow).not.toBe("none");
    await userEvent.hover(highlighted);
    await waitFor(() => expect(getComputedStyle(highlighted).boxShadow).toBe("none"));

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(canvas.getByRole("button", { name: "More actions" })).toHaveFocus());
  },
};

export const ALongName: Story = {
  args: {
    trigger,
    groups: [
      [
        { name: "Change component to another of the same kind…", icon: Replace },
        { name: "Duplicate", icon: Copy, keys: { shown: ["⌘", "D"], aria: "Meta+D Control+D" } },
      ],
    ],
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button"));
    await expect(await screen.findByRole("menu")).toBeVisible();
  },
};

const IGNORE_NOTE = "Saved with the design. The pull request check does not fail for it.";

export const LinesAndANote: Story = {
  args: {
    trigger: <Button variant="outline">Ignore</Button>,
    groups: [
      [
        { name: "Ignore for this call", line: "Shop API → Orders" },
        { name: "Ignore for this design", line: "All 3 calls, and any new one" },
      ],
    ],
    note: IGNORE_NOTE,
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button"));
    const entry = await screen.findByRole("menuitem", { name: "Ignore for this call" });
    await expect(entry).toHaveAccessibleDescription("Shop API → Orders");
    await expect(screen.getByRole("menu")).toHaveAccessibleDescription(IGNORE_NOTE);
  },
};

export const AHeading: Story = {
  args: {
    trigger: <Button variant="ghost" size="icon" aria-label="Account" />,
    heading: { name: "Someone", line: "someone@example.test" },
    align: "end",
    groups: [
      [{ name: "Scenarios" }, { name: "Designs" }, { name: "Connections" }],
      [{ name: "Sign out" }],
    ],
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button"));
    await expect(await screen.findByRole("menu")).toBeVisible();
  },
};
