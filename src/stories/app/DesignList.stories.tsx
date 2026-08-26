import { expect, screen, userEvent, waitFor } from "storybook/test";

import { DesignList } from "@/components/designs/design-list";
import { Toaster } from "@/components/ui/toast";

import { holdActionsPending } from "../stub-control";

import type { DesignSnapshot } from "@/storage/design/designs";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Every design you own, and the state where you own none.
 *
 * `DesignSnapshot` is imported as a TYPE, which matters more than it looks:
 * `storage/design/designs.ts` starts with `import "server-only"`, so a value
 * import would drag Postgres into the bundle. The type erases at build and the
 * marker never runs.
 *
 * Note `updatedAt` is required by the type and never rendered — the row shows
 * only the title. That is a leftover from the content hash the list used to
 * badge, which was dropped once auditing found the badge was its only consumer.
 */
const meta = {
  title: "App/DesignList",
  component: DesignList,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="w-[520px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DesignList>;

export default meta;

type Story = StoryObj<typeof meta>;

const DESIGNS: DesignSnapshot[] = [
  {
    id: "cmd8x2k1a0001qz3f7t9v0abc",
    title: "Checkout write path",
    nodeCount: 12,
    updatedAt: new Date("2026-08-16T09:14:00Z"),
  },
  {
    id: "cmd8x2k1a0002qz3f7t9v0def",
    title: "Ingest fan-out — v3",
    nodeCount: 7,
    updatedAt: new Date("2026-08-14T17:02:00Z"),
  },
  {
    id: "cmd8x2k1a0003qz3f7t9v0ghi",
    title: "Search read replicas (spike)",
    nodeCount: 21,
    updatedAt: new Date("2026-08-03T11:47:00Z"),
  },
];

export const Default: Story = { args: { designs: DESIGNS } };

export const Empty: Story = { args: { designs: [] } };

/** A title long enough to prove the row truncates rather than wrapping. */
export const LongTitle: Story = {
  args: {
    designs: [
      ...DESIGNS,
      {
        id: "cmd8x2k1a0004qz3f7t9v0jkl",
        title: "Order fulfilment — regional failover with cross-AZ replication and a warm standby",
        // One, so the singular is covered by a story rather than only by the code.
        nodeCount: 1,
        updatedAt: new Date("2026-08-17T08:00:00Z"),
      },
    ],
  },
};

/**
 * Mid-delete. The trigger holds its width as "Delete" becomes "Deleting…", and
 * the dialog's own confirm does the same.
 */
export const Deleting: Story = {
  args: { designs: DESIGNS },
  beforeEach: holdActionsPending,
  play: async ({ canvas }) => {
    const row = DESIGNS[0];
    if (!row) throw new Error("expected a seeded design");

    const [firstDelete] = canvas.getAllByRole("button", { name: /delete/i });
    if (!firstDelete) throw new Error("expected a delete trigger per row");
    await userEvent.click(firstDelete);
    await userEvent.type(await screen.findByLabelText(/type/i), row.title);
    await userEvent.click(await screen.findByRole("button", { name: /^delete design$/i }));

    // By NAME rather than by text. Both faces of a pending button stay in the
    // DOM so the box cannot resize, so every row's hidden face also contains
    // the string "Deleting…" — only the accessible name says which is live.
    const inFlight = await screen.findAllByRole("button", { name: "Deleting…" });
    inFlight.forEach((button) => {
      expect(button).toBeDisabled();
    });
  },
};

/**
 * The failure, which is the reason this path has a toast at all: the dialog
 * closes itself on confirm, so there is no inline surface left to report into.
 */
export const DeleteFailed: Story = {
  args: { designs: DESIGNS },
  decorators: [
    (Story) => (
      <>
        <Story />
        <Toaster />
      </>
    ),
  ],
  play: async ({ canvas }) => {
    const row = DESIGNS[0];
    if (!row) throw new Error("expected a seeded design");

    const [firstDelete] = canvas.getAllByRole("button", { name: /delete/i });
    if (!firstDelete) throw new Error("expected a delete trigger per row");
    await userEvent.click(firstDelete);
    await userEvent.type(await screen.findByLabelText(/type/i), row.title);
    await userEvent.click(await screen.findByRole("button", { name: /^delete design$/i }));

    // `waitFor`, because the toast enters from `opacity-0` — `findByText`
    // resolves the moment it is in the DOM, which is a frame before it is seen.
    const reported = await screen.findByText(/could not delete/i);
    await waitFor(() => {
      expect(reported).toBeVisible();
    });
  },
};
