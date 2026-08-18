import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The right-click menu, which is the one primitive here that cannot be shown
 * open.
 *
 * There is no `defaultOpen` on a context menu — it opens where the pointer was,
 * so without a real right-click there is no position for it to take. The story
 * is therefore the trigger region plus an instruction, and the menu is what you
 * get by using it.
 *
 * The trigger needs an explicitly sized region for the same reason: the app
 * passes it the board, which fills its grid cell.
 */
const meta = {
  title: "UI/ContextMenu",
  component: ContextMenuContent,
  tags: ["autodocs"],
} satisfies Meta<typeof ContextMenuContent>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <ContextMenu>
      <ContextMenuTrigger
        render={
          <div className="flex h-64 w-full items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground" />
        }
      >
        Right-click anywhere in here
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem>
          Duplicate
          <ContextMenuShortcut>⌘D</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem>Bring to front</ContextMenuItem>
        <ContextMenuItem>Send to back</ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem>
          Group
          <ContextMenuShortcut>⌘G</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem disabled>Ungroup</ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem variant="destructive">
          Delete
          <ContextMenuShortcut>⌫</ContextMenuShortcut>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  ),
};
