import { expect } from "storybook/test";

import { LocalRepositoryDesigns } from "@/components/workspace/local-repository-designs";
import { commit } from "@/workspace/storage/history";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The designs in one repository this browser holds.
 *
 * **The local half of the address chain.** `/designs/<host>/<projectPath>` lists
 * a remote repository's designs; this is the same page one segment over, so
 * truncating a local design's URL walks up to something rather than 404ing.
 * There was no such page before Phase 38, which is why a local design was
 * reachable only at the moment you made one. `docs/MILESTONE-38.md`
 *
 * Every story seeds a real repository in IndexedDB rather than a fixture,
 * because there is nothing else to seed: the component reads the disk, and a
 * stub of `readRepositories` would test the row and not the reading. Each gets
 * its own workspace so one story's state is not the next one's.
 */
const meta = {
  title: "App/LocalRepositoryDesigns",
  component: LocalRepositoryDesigns,
  tags: ["autodocs"],
} satisfies Meta<typeof LocalRepositoryDesigns>;

export default meta;

type Story = StoryObj<typeof meta>;

const TEXT = "schema: sdc/design@2\ntitle: Checkout\n";
const AUTHOR = { name: "Ada Lovelace", email: "ada@example.com" };

const seed = async (workspaceId: string, id: string, designs: string[]) => {
  await initRepository(workspaceId, id);
  for (const design of designs) {
    await writeFile(workspaceId, id, `${design}.design.yaml`, TEXT);
  }
  await commit(workspaceId, id, "start something", AUTHOR);
};

/** What a repository with designs in it looks like, addressed one per row. */
export const Designs: Story = {
  args: { workspaceId: "story-local-repo", repositoryId: "scratch" },
  loaders: [
    async () => {
      await seed("story-local-repo", "scratch", ["orders-write-path", "systems/checkout"]);
      return {};
    },
  ],
  play: async ({ canvas }) => {
    const flat = await canvas.findByRole("link", { name: "orders-write-path" });
    await expect(flat).toHaveAttribute("href", "/designs/local/scratch/orders-write-path");

    // A nested name keeps its slashes, because the route is a catch-all. This
    // is the case a single encoded segment would have broken — `systems%2F…`
    // would not match `[...design]` as two segments.
    const nested = await canvas.findByRole("link", { name: "systems/checkout" });
    await expect(nested).toHaveAttribute("href", "/designs/local/scratch/systems/checkout");
  },
};

/** A repository with none in it yet, which a fresh `initRepository` leaves. */
export const NoDesigns: Story = {
  args: { workspaceId: "story-local-repo-bare", repositoryId: "bare" },
  loaders: [
    async () => {
      await initRepository("story-local-repo-bare", "bare");
      return {};
    },
  ],
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/No designs in it yet/)).toBeVisible();
  },
};

/**
 * An address that names a repository this browser does not hold.
 *
 * **Words rather than a 404**, and the reason is that only the client can know.
 * The server never learns whether a local repository exists — it is IndexedDB —
 * so a 404 would have to be rendered after mount anyway. Saying it in words
 * also says WHY: a cleared profile is the ordinary cause, and it is not a
 * broken link.
 */
export const NotHeld: Story = {
  args: { workspaceId: "story-local-repo-missing", repositoryId: "never-made" },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/not holding that repository/)).toBeVisible();
    await expect(await canvas.findByRole("link", { name: "All designs" })).toHaveAttribute(
      "href",
      "/designs",
    );
  },
};
