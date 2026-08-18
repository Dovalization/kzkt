import { CircleUser, LogOut, PanelsTopLeft, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The menu hung off a button, held open so the items are the story.
 *
 * The popup takes its width from the trigger (`w-(--anchor-width)`), so an icon
 * button produces an icon-width menu unless a `className` says otherwise —
 * which is why every call site in the app passes one.
 *
 * `destructive` is the only item variant. It is a colour, not a confirmation:
 * an item that cannot be undone still needs a dialog behind it.
 */
const meta = {
  title: "UI/DropdownMenu",
  component: DropdownMenuContent,
  tags: ["autodocs"],
} satisfies Meta<typeof DropdownMenuContent>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <DropdownMenu defaultOpen>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" aria-label="Account: Guilherme Doval" />}
      >
        <CircleUser aria-hidden className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        {/* The label has to be INSIDE a group — Base UI reads `MenuGroupContext`
            from it and throws otherwise. `account-menu.tsx` sidesteps this by
            drawing its identity block as a plain div, which is the other valid
            answer when the heading is not labelling a group of items. */}
        <DropdownMenuGroup>
          <DropdownMenuLabel>Guilherme Doval</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem>
            <PanelsTopLeft aria-hidden className="size-4" />
            Designs
            <DropdownMenuShortcut>⌘D</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem>
            <CircleUser aria-hidden className="size-4" />
            Scenarios
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive">
          <LogOut aria-hidden className="size-4" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
};

export const Destructive: Story = {
  render: () => (
    <DropdownMenu defaultOpen>
      <DropdownMenuTrigger render={<Button variant="outline" />}>Actions</DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48">
        <DropdownMenuItem>Duplicate</DropdownMenuItem>
        <DropdownMenuItem>Bring to front</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive">
          <Trash2 aria-hidden className="size-4" />
          Delete
          <DropdownMenuShortcut>⌫</DropdownMenuShortcut>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
};
