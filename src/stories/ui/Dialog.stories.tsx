import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The modal, held open so the content is the story rather than the button.
 *
 * `DialogContent` supplies its own portal and overlay — wrapping it in another
 * `DialogPortal` is the usual mistake and produces two overlays. It is also
 * `fixed` and centred, so it escapes the preview's padding decorator entirely;
 * that is correct behaviour, not a story bug.
 *
 * Note the two `showCloseButton` defaults disagree on purpose: the content's
 * corner X is on, the footer's Close button is off.
 */
const meta = {
  title: "UI/Dialog",
  component: DialogContent,
  tags: ["autodocs"],
} satisfies Meta<typeof DialogContent>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <Dialog defaultOpen>
      <DialogTrigger render={<Button variant="outline" />}>Open</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Name this design</DialogTitle>
          <DialogDescription>You can rename it later from the canvas.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <Input placeholder="Checkout write path" />
        </div>
        <DialogFooter showCloseButton>
          <Button>Create</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
};

/** A destructive confirmation — the shape a revert or a delete takes. */
export const Confirmation: Story = {
  render: () => (
    <Dialog defaultOpen>
      <DialogTrigger render={<Button variant="destructive" />}>Delete</DialogTrigger>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Delete “Checkout write path”?</DialogTitle>
          <DialogDescription>
            This removes the document and its history. It cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter showCloseButton>
          <Button variant="destructive">Delete</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
};
