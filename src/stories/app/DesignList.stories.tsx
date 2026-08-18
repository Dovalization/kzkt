import { DesignList } from "@/components/designs/design-list";

import type { DesignSummary } from "@/design/storage/designs";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Every design you own, and the state where you own none.
 *
 * `DesignSummary` is imported as a TYPE, which matters more than it looks:
 * `design/storage/designs.ts` starts with `import "server-only"`, so a value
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

const DESIGNS: DesignSummary[] = [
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
