import { expect, userEvent, waitFor, within } from "storybook/test";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { buildDesignFile } from "@/components/canvas/design-file";
import { DesignLocationProvider } from "@/components/canvas/design-location";
import { TitleAndLocationDialog } from "@/components/canvas/title-and-location-dialog";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";
import { SHARED_WORKSPACE_ID, toAccountWorkspaceId } from "@/workspace/workspace";

import { designScene } from "./harness";

import type { LocalStore } from "@/workspace/local-store";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { ReactNode } from "react";

/**
 * The title of a design and where it is kept, in one dialog over the board. A visitor is told where
 * the design is kept, a design in My local designs stays there, and a signed-in user can move a
 * shared design to My local designs or save a copy there.
 *
 * Each story seeds a real repository in IndexedDB, in a workspace of its own.
 */
const MINE: LocalStore = { workspaceId: toAccountWorkspaceId("story"), addressSegment: "ada" };

const toLocalScene = (workspaceId: string, repositoryId: string) => {
  const scene = designScene();
  if (scene.name !== "design") throw new Error("designScene should be a design");
  return {
    ...scene,
    design: {
      ...scene.design,
      repository: {
        repositoryId,
        workspaceId,
        designPath: "checkout.design.yaml",
        author: { name: "Ada Lovelace", email: "ada@example.com" },
      },
    },
  };
};

const seedLocalDesign = async (workspaceId: string, repositoryId: string) => {
  const scene = designScene();
  if (scene.name !== "design" || scene.design.workload === undefined) {
    throw new Error("designScene should be a design with a workload");
  }
  await initRepository(workspaceId, repositoryId);
  await writeFile(
    workspaceId,
    repositoryId,
    "checkout.design.yaml",
    buildDesignFile(scene.design.design, scene.design.workload),
  );
  return {};
};

const inLocalDesign = (
  workspaceId: string,
  repositoryId: string,
  accountStore: LocalStore | undefined,
) => {
  const scene = toLocalScene(workspaceId, repositoryId);
  const InLocalDesign = (Story: () => ReactNode) => (
    <DesignLocationProvider accountStore={accountStore}>
      <CanvasProviders scene={scene}>
        <Story />
      </CanvasProviders>
    </DesignLocationProvider>
  );
  return InLocalDesign;
};

const meta = {
  title: "Canvas/TitleAndLocationDialog",
  component: TitleAndLocationDialog,
  tags: ["autodocs"],
  args: { title: "Checkout", isOpen: true, onOpenChange: () => {} },
} satisfies Meta<typeof TitleAndLocationDialog>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A visitor: no choice of location, and one line that offers a sign-in. */
export const Visitor: Story = {
  decorators: [inLocalDesign(SHARED_WORKSPACE_ID, "local-story-visitor", undefined)],
  loaders: [async () => await seedLocalDesign(SHARED_WORKSPACE_ID, "local-story-visitor")],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await expect(await page.findByText(/Kept in this browser/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  },
};

/** A design in My local designs stays there: there is no move out of it. */
export const MyLocalDesigns: Story = {
  decorators: [inLocalDesign(MINE.workspaceId, "local-story-mine", MINE)],
  loaders: [async () => await seedLocalDesign(MINE.workspaceId, "local-story-mine")],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await expect(await page.findByText(/Kept in: My local designs/)).toBeVisible();
  },
};

/** A shared design, signed in: choose My local designs, and Move and "Save a copy" appear. */
export const SharedSignedIn: Story = {
  decorators: [inLocalDesign(SHARED_WORKSPACE_ID, "local-story-shared", MINE)],
  loaders: [async () => await seedLocalDesign(SHARED_WORKSPACE_ID, "local-story-shared")],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole("radio", { name: /^My local designs/ }));
    await expect(page.getByRole("button", { name: "Move" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save a copy" })).toBeVisible();
  },
};

/** The dice at the end of the Title field draws a new generated title into the field, and saves nothing. */
export const RegenerateName: Story = {
  decorators: [inLocalDesign(SHARED_WORKSPACE_ID, "local-story-dice", undefined)],
  loaders: [async () => await seedLocalDesign(SHARED_WORKSPACE_ID, "local-story-dice")],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const field = await page.findByRole("textbox", { name: "Title" });
    const before = (field as HTMLInputElement).value;

    const dice = page.getByRole("button", { name: "Regenerate name" });
    await userEvent.click(dice);

    await waitFor(async () => {
      await expect(field).not.toHaveValue(before);
    });
    await expect((field as HTMLInputElement).value).toMatch(/^[A-Z][a-z]+ [a-z]+( \d+)?$/);
    // The accessibility check reads the colours, and mid-fade the new name has none yet.
    const animations = [...field.getAnimations(), ...dice.getAnimations({ subtree: true })];
    await Promise.all(animations.map((animation) => animation.finished));
  },
};
