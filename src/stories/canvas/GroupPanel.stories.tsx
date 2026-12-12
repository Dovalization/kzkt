import { expect, within } from "storybook/test";

import { GroupPanel } from "@/components/canvas/inspector/group-panel";

import { canvasHarness, NODE } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Group } from "kzkt/design/design";

/**
 * A group's own panel: rename, tag, and add or remove member nodes.
 *
 * Groups are organisational, not structural — dissolving one leaves its
 * children alone — and the panel says so by having no destructive control
 * beyond removing a membership.
 *
 * Authoring is scoped to NODE children even though the schema allows a group to
 * name another group: `setGroup` accepts the nested shape, but no UI creates it,
 * which matches the matcher staying direct-membership-only rather than growing
 * a picker for a question nobody can ask yet.
 *
 * No corpus scenario ships a group, so these are hand-authored — the one place
 * in these stories where the fixture is not the registry's.
 */
const meta = {
  title: "Canvas/Inspector/GroupPanel",
  component: GroupPanel,
  tags: ["autodocs"],
  decorators: [canvasHarness({ className: "w-(--inspector-width) border border-border bg-card" })],
} satisfies Meta<typeof GroupPanel>;

export default meta;

type Story = StoryObj<typeof meta>;

const group = (overrides: Partial<Group>): Group => ({
  id: "grp-checkout",
  label: "Checkout path",
  tags: [],
  childIds: [],
  ...overrides,
});

/** Two members and a suggested tag, which is the ordinary case. */
export const Default: Story = {
  args: {
    group: group({ tags: ["deployment"], childIds: [NODE.orders, NODE.records] }),
  },
};

/** Free-entry tags beside the suggested ones — the chips do not close the set. */
export const CustomTags: Story = {
  args: {
    group: group({
      tags: ["deployment", "ownership", "payments-team"],
      childIds: [NODE.orders, NODE.records],
    }),
  },
};

/** A team boundary: each member with no owners of its own takes these (ADR-048). */
export const WithOwners: Story = {
  args: {
    group: group({ owners: ["Payments"], childIds: [NODE.orders, NODE.records] }),
  },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    await expect(panel.getByRole("button", { name: "Remove Payments as owner" })).toBeVisible();
    await expect(panel.getByRole("textbox", { name: "Add an owner" })).toBeVisible();
  },
};

/** A group with nothing in it yet, which is a state authoring can reach. */
export const Empty: Story = { args: { group: group({}) } };
