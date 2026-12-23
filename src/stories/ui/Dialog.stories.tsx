import { Pencil } from "lucide-react";
import { fn, screen } from "storybook/test";

import { Button } from "@/components/ui/button";
import {
  DestructiveDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { DesignIcon } from "@/components/ui/icons";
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
        <DialogHeader icon={<Pencil aria-hidden />}>
          <DialogTitle>Name this design</DialogTitle>
        </DialogHeader>
        <DialogDescription>You can rename it later from the canvas.</DialogDescription>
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

/*
 * The destructive variant.
 *
 * There is no hand-composed confirmation story here on purpose: once a real
 * `DestructiveDialog` exists, a story showing the parts assembled by hand
 * teaches the version without the guardrails.
 *
 * The delete this was built for removed a design and its whole history on one
 * click of a `ghost` button. A plain confirmation would not have helped much:
 * a confirm button under the pointer is one more click in the same place, and
 * the failure mode is acting without reading.
 *
 * Typing the NAME is what makes that hard to do by accident — it cannot be
 * satisfied without looking at which row you are on, which is exactly the fact
 * a mis-click gets wrong. A fixed word like "DELETE" would become muscle
 * memory, and muscle memory is what this interrupts.
 *
 * Matching is exact: not trimmed, not case-folded. "Almost typed it" is not
 * evidence that anybody read the row.
 */
const DESTRUCTIVE = {
  trigger: (
    <Button size="xs" variant="ghost">
      Delete
    </Button>
  ),
  title: "Delete this design?",
  subject: {
    icon: <DesignIcon aria-hidden className="size-7" />,
    name: "Checkout write path",
    meta: "12 nodes \u00b7 edited 2 days ago",
  },
  warning: "This cannot be undone, and nobody can restore it for you.",
  consequences:
    "This permanently deletes the design, its full edit history, every saved run, and removes access for everyone it is shared with.",
  confirmLabel: "Delete design",
  pendingLabel: "Deleting\u2026",
  onConfirm: fn(),
};

/** The plain form. Nothing to type — a moment to read, and out. */
export const Destructive: Story = {
  render: () => <DestructiveDialog {...DESTRUCTIVE} />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /delete/i }));
  },
};

/** With `confirmPhrase`, for the deletes there is no coming back from. */
export const DestructiveTypeToConfirm: Story = {
  render: () => <DestructiveDialog {...DESTRUCTIVE} confirmPhrase="Checkout write path" />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /delete/i }));
  },
};

/**
 * A near miss, still refused — case matters.
 *
 * `screen` rather than `canvas`: the dialog portals to `<body>`, outside the
 * story's own root.
 */
export const DestructiveNearMiss: Story = {
  render: () => <DestructiveDialog {...DESTRUCTIVE} confirmPhrase="Checkout write path" />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /delete/i }));
    await userEvent.type(await screen.findByRole("textbox"), "checkout write path");
  },
};

/**
 * Confirmed and in flight.
 *
 * The confirm goes through `Button`'s own `isPending`, so it holds its width as
 * "Delete design" becomes "Deleting…" — a footer that resized under the pointer
 * was the reason those two faces both stay in the DOM.
 */
export const DestructivePending: Story = {
  render: () => <DestructiveDialog {...DESTRUCTIVE} isPending />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /delete/i }));
  },
};

/** Typed exactly, so the action is available. */
export const DestructiveArmed: Story = {
  render: () => <DestructiveDialog {...DESTRUCTIVE} confirmPhrase="Checkout write path" />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /delete/i }));
    await userEvent.type(await screen.findByRole("textbox"), "Checkout write path");
  },
};
