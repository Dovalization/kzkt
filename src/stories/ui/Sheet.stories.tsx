import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The panel that slides in from an edge.
 *
 * Nothing in this app renders one directly — `Sidebar` is its only consumer,
 * and only on its mobile branch, where a panel that would otherwise pin to the
 * viewport becomes a drawer instead. That makes this the one primitive here
 * whose story is mostly a reference for a thing you meet indirectly.
 *
 * It is `fixed` to the viewport by design, so it escapes the preview's padding
 * and fixes to the browser edge. That is correct behaviour rather than a story
 * artefact — a drawer anchored to its container would not be a drawer.
 */
const meta = {
  title: "UI/Sheet",
  component: SheetContent,
  tags: ["autodocs"],
} satisfies Meta<typeof SheetContent>;

export default meta;

type Story = StoryObj<typeof meta>;

const panel = (side: "top" | "right" | "bottom" | "left") => (
  <Sheet defaultOpen>
    <SheetTrigger render={<Button variant="outline" />}>Open {side}</SheetTrigger>
    <SheetContent side={side}>
      <SheetHeader>
        <SheetTitle>Filters</SheetTitle>
        <SheetDescription>Narrow the list without leaving the page.</SheetDescription>
      </SheetHeader>
      <SheetFooter>
        <SheetClose render={<Button variant="outline" />}>Cancel</SheetClose>
        <Button>Apply</Button>
      </SheetFooter>
    </SheetContent>
  </Sheet>
);

/** The default edge. */
export const Default: Story = { render: () => panel("right") };

/** From the left, which is the edge `Sidebar`'s mobile branch uses. */
export const FromTheLeft: Story = { render: () => panel("left") };

/** From the bottom, the shape a phone-sized picker usually takes. */
export const FromTheBottom: Story = { render: () => panel("bottom") };

/**
 * Without the corner close button.
 *
 * `SheetContent` supplies its own portal and overlay — wrapping it in another
 * is the usual mistake and produces two scrims.
 */
export const WithoutACloseButton: Story = {
  render: () => (
    <Sheet defaultOpen>
      <SheetTrigger render={<Button variant="outline" />}>Open</SheetTrigger>
      <SheetContent side="right" showCloseButton={false}>
        <SheetHeader>
          <SheetTitle>Confirm before leaving</SheetTitle>
          <SheetDescription>
            No corner X, so the only ways out are the buttons below.
          </SheetDescription>
        </SheetHeader>
        <SheetFooter>
          <SheetClose render={<Button variant="outline" />}>Cancel</SheetClose>
          <Button>Save</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  ),
};
