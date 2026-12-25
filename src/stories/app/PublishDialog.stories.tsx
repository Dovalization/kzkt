import { expect, userEvent, waitFor, within } from "storybook/test";

import { PublishDialog } from "@/components/workspace/publish-dialog";
import { succeed } from "@/shared/utils/result";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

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

const openPublish = async (canvasElement: HTMLElement) => {
  const owner = within(canvasElement.ownerDocument.body);
  await userEvent.click(owner.getByRole("button", { name: /publish to a repository/i }));
  return owner;
};

/** The list could not be asked for, so there is a way to ask again. */
export const NoListOfRepositories: Story = {
  args: { fetchTargets: async () => succeed({ kind: "unavailable" }) },
  play: async ({ canvasElement }) => {
    const owner = await openPublish(canvasElement);

    await expect(await owner.findByRole("alert")).toHaveTextContent(
      "Could not list your repositories",
    );
    await expect(owner.getByRole("button", { name: "Try again" })).toBeVisible();
  },
};

const LISTED_TARGET = { gitProvider: "github", host: "github.com", defaultBranch: "main" } as const;

/** Each repository is a row in one box under its label, and what publishing sends is the note at the foot. */
export const Listed: Story = {
  args: {
    fetchTargets: async () =>
      succeed({
        kind: "listed",
        targets: [
          { ...LISTED_TARGET, projectPath: "acme/designs", isPrivate: true },
          { ...LISTED_TARGET, projectPath: "acme/platform", isPrivate: false },
        ],
        choosable: [],
      }),
  },
  play: async ({ canvasElement }) => {
    const owner = await openPublish(canvasElement);

    const list = await owner.findByRole("list", { name: "Repository" });
    await expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    await expect(owner.getByRole("dialog")).toHaveAccessibleDescription(
      /every commit here is sent, in order/i,
    );
  },
};

const UNCOMMITTED = { workspaceId: "story-publish-uncommitted", repositoryId: "local-uncommitted" };

/** Publishing sends commits, so a change that is not committed stops it, and the way to commit is here. */
export const ChangesNotCommitted: Story = {
  args: {
    ...UNCOMMITTED,
    fetchTargets: async () =>
      succeed({
        kind: "listed",
        targets: [
          {
            gitProvider: "github",
            host: "github.com",
            projectPath: "ada/designs",
            defaultBranch: "main",
            isPrivate: true,
          },
        ],
        choosable: [],
      }),
  },
  beforeEach: async () => {
    const { workspaceId, repositoryId } = UNCOMMITTED;
    await initRepository(workspaceId, repositoryId);
    await writeFile(workspaceId, repositoryId, "checkout.design.yaml", "title: Checkout\n");
  },
  play: async ({ canvasElement }) => {
    const owner = await openPublish(canvasElement);
    await userEvent.click(await owner.findByRole("button", { name: "Publish" }));

    await expect(await owner.findByRole("alert")).toHaveTextContent(
      "Your changes on main are not committed.",
    );
    await expect(owner.getByRole("button", { name: "Commit" })).toBeVisible();
    await waitFor(() => expect(owner.getByRole("button", { name: "Publish" })).toBeEnabled());
  },
};
