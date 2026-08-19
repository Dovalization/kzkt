import { Skeleton } from "@/components/ui/skeleton";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * A placeholder while something loads.
 *
 * Nothing in the app renders one yet — `SidebarMenuSkeleton` is its only
 * importer and no surface mounts it. It is here so the primitive is visible
 * rather than discovered later and re-invented, and because the app's loading
 * story is otherwise entirely `Spinner`: a skeleton is for content whose SHAPE
 * is known ahead of time, a spinner for an action whose duration is not.
 */
const meta = {
  title: "UI/Skeleton",
  component: Skeleton,
  tags: ["autodocs"],
} satisfies Meta<typeof Skeleton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { render: () => <Skeleton className="h-4 w-48" /> };

/** The shape a design row would leave behind. */
export const ARow: Story = {
  render: () => (
    <div className="flex w-[420px] items-center gap-2.5 py-3">
      <Skeleton className="size-4 shrink-0 rounded-sm" />
      <Skeleton className="h-4 flex-1" />
      <Skeleton className="h-6 w-14 shrink-0 rounded-full" />
    </div>
  ),
};
