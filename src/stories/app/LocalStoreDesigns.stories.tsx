import { expect } from "storybook/test";

import { LocalStoreDesigns } from "@/components/workspace/local-store-designs";
import { commit } from "@/workspace/storage/history";
import { recordOrigin } from "@/workspace/storage/remote";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The designs in one home in this browser, each at its own name. ADR-047
 *
 * Every story seeds real repositories in IndexedDB rather than a fixture, because there is nothing
 * else to seed: the component reads the disk, and a stub of `readRepositories` would test the row
 * and not the reading. Each gets its own workspace so one story's state is not the next one's.
 */
const meta = {
  title: "App/LocalStoreDesigns",
  component: LocalStoreDesigns,
  tags: ["autodocs"],
} satisfies Meta<typeof LocalStoreDesigns>;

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

/** Designs from two repositories, addressed by the store and the name, one per row. */
export const Designs: Story = {
  args: { store: { workspaceId: "story-local-store", addressSegment: "ada" } },
  loaders: [
    async () => {
      await seed("story-local-store", "scratch-one", ["orders-write-path"]);
      await seed("story-local-store", "scratch-two", ["systems/checkout"]);
      return {};
    },
  ],
  play: async ({ canvas }) => {
    const flat = await canvas.findByRole("link", { name: "orders-write-path" });
    await expect(flat).toHaveAttribute("href", "/designs/local/ada/orders-write-path");

    // A nested name keeps its slashes, because the route is a catch-all. This
    // is the case a single encoded segment would have broken — `systems%2F…`
    // would not match `[...design]` as two segments.
    const nested = await canvas.findByRole("link", { name: "systems/checkout" });
    await expect(nested).toHaveAttribute("href", "/designs/local/ada/systems/checkout");
  },
};

/** A design in a repository with a remote has the repository's own address, so it is not here. */
export const NotACloneDesign: Story = {
  args: { store: { workspaceId: "story-local-store-clone", addressSegment: "ada" } },
  loaders: [
    async () => {
      await seed("story-local-store-clone", "scratch", ["orders-write-path"]);
      await seed("story-local-store-clone", "clone", ["checkout"]);
      await recordOrigin("story-local-store-clone", "clone", {
        gitProvider: "github",
        host: "github.com",
        projectPath: "acme/platform",
      });
      return {};
    },
  ],
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("link", { name: "orders-write-path" })).toBeVisible();
    await expect(canvas.queryByRole("link", { name: "checkout" })).toBeNull();
  },
};

/** A store with nothing in it, which a cleared profile also leaves. */
export const NoDesigns: Story = {
  args: { store: { workspaceId: "story-local-store-empty", addressSegment: "ada" } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/No designs here yet/)).toBeVisible();
  },
};
