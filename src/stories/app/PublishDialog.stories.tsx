import { expect, userEvent, waitFor, within } from "storybook/test";

import { PublishDialog } from "@/components/workspace/publish-dialog";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Giving a design that lives here somewhere to go.
 *
 * **Publishing is a push.** There is no upload path of its own: the repository
 * gets an origin, and every commit in it replays through the provider port
 * under the message it was written with. Phase 33
 *
 * **What these cover is the answer nobody wanted.** The picker's first version
 * dropped per-connection failures, so a REJECTED credential rendered as "KZKT
 * is not installed on any repository yet" — sending somebody to re-grant access
 * that was never the problem, which is the exact conflation
 * Phase 32 records being removed from `listRepositories`. It came
 * back one surface over and was found by using it. Storybook's session stub
 * answers `null`, so every action here refuses — which is the branch worth
 * fixing.
 */
const meta = {
  title: "App/PublishDialog",
  component: PublishDialog,
  tags: ["autodocs"],
  args: {
    workspaceId: "story-publish",
    repositoryId: "local-story",
    design: "payments-fan-out",
  },
} satisfies Meta<typeof PublishDialog>;

export default meta;

type Story = StoryObj<typeof meta>;

/** What it says before you open it: what will happen, and what will not. */
export const Closed: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: /publish to a repository/i })).toBeVisible();
  },
};

/**
 * The provider is asked when the dialog opens, not before — it is a round trip.
 *
 * With no session behind it the action refuses, and the dialog says so rather
 * than showing an empty list. An empty list would read as "you have nowhere to
 * publish", which is a different and much more misleading thing.
 */
export const NowhereToPublish: Story = {
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(canvas.getByRole("button", { name: /publish to a repository/i }));

    const owner = within(canvasElement.ownerDocument.body);
    await expect(await owner.findByRole("dialog")).toBeVisible();

    // With no session the answer is a plain refusal, and it SAYS so rather than rendering an empty
    // list, which would read as "you have nowhere to go".
    await waitFor(
      () => {
        expect(owner.getByRole("dialog").textContent).toMatch(/sign in to publish this design/i);
      },
      { timeout: 5000 },
    );
  },
};
