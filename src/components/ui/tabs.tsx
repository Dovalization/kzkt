"use client";

import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";

import { SEGMENT_CLASS, SEGMENTS_CLASS } from "@/components/ui/segmented-control";
import { cn } from "@/shared/utils/cn";

function Tabs({ className, ...props }: TabsPrimitive.Root.Props) {
  return (
    <TabsPrimitive.Root data-slot="tabs" className={cn("flex flex-col", className)} {...props} />
  );
}

/** A line under the active tab, or the shape of a segmented control. */
type TabLook = "line" | "segments";

const LIST_LOOK: Record<TabLook, string> = {
  line: "flex items-stretch overflow-x-auto",
  segments: SEGMENTS_CLASS,
};

const TAB_LOOK: Record<TabLook, string> = {
  line: "focus-ring flex shrink-0 items-center gap-2 border-b-2 border-transparent px-3 py-2 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-inset data-active:border-b-current-choice data-active:text-foreground",
  segments: SEGMENT_CLASS,
};

interface LookProps {
  look?: TabLook | undefined;
}

function TabsList({ className, look = "line", ...props }: TabsPrimitive.List.Props & LookProps) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn(LIST_LOOK[look], className)}
      {...props}
    />
  );
}

function TabsTab({ className, look = "line", ...props }: TabsPrimitive.Tab.Props & LookProps) {
  return (
    <TabsPrimitive.Tab data-slot="tabs-tab" className={cn(TAB_LOOK[look], className)} {...props} />
  );
}

function TabsPanel({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-panel"
      className={cn("outline-none", className)}
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsPanel, TabsTab };
