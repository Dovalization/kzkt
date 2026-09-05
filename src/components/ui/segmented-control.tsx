"use client";

import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";

import { cn } from "@/shared/utils/cn";

/**
 * One control split into segments, exactly one of which is always chosen.
 *
 * **A radio group wearing segments, and the primitive is the point.** shadcn has
 * no `segmented-control` in its registry and its own examples build the look out
 * of `ToggleGroup` — which was tried here and is wrong in one way that matters:
 * a toggle group permits DESELECTION, so pressing the chosen segment leaves
 * nothing chosen. That has to be suppressed in the change handler, which patches
 * the symptom and leaves the control still believing "none" is a legal state,
 * and still announcing itself as N independent pressed buttons.
 *
 * `RadioGroup` cannot reach that state by construction. It also brings what a
 * mode switch should already have: `role="radiogroup"`, arrow keys moving
 * between segments rather than tabbing through them, and "1 of 2" read out
 * correctly.
 *
 * Segments share edges and the group owns the border, which is what makes it
 * read as one object rather than as buttons that happen to be adjacent.
 *
 * Sized by its labels rather than by whatever holds it. A mode switch with two
 * short words in it, stretched across a panel, reads as a thing with something
 * missing from the middle — and the widths then say nothing, since they are the
 * container's rather than the options'.
 */

function SegmentedControl({ className, ...props }: RadioGroupPrimitive.Props) {
  return (
    <RadioGroupPrimitive
      data-slot="segmented-control"
      className={cn(
        "inline-flex w-fit items-stretch rounded-lg border border-input bg-muted/40 p-0.5",
        className,
      )}
      {...props}
    />
  );
}

function SegmentedControlItem({ className, children, ...props }: RadioPrimitive.Root.Props) {
  return (
    <RadioPrimitive.Root
      data-slot="segmented-control-item"
      className={cn(
        "rounded-md px-3 py-1.5 text-sm whitespace-nowrap text-muted-foreground outline-none",
        "transition-colors hover:text-foreground",
        "focus-visible:ring-3 focus-visible:ring-ring/50",
        // The chosen segment is the one that looks like a surface; the rest are
        // labels on the group's own ground.
        "data-checked:bg-background data-checked:text-foreground data-checked:shadow-sm",
        className,
      )}
      {...props}
    >
      {children}
    </RadioPrimitive.Root>
  );
}

export { SegmentedControl, SegmentedControlItem };
