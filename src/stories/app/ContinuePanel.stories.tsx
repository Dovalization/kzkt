import { expect } from "storybook/test";

import { ContinuePanel } from "@/components/menu/continue-panel";
import { SHARED_STORE, toAccountStore } from "@/workspace/local-store";
import { commit } from "@/workspace/storage/history";
import { writeRecentDesign } from "@/workspace/storage/recent";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

import type { LocalStore } from "@/workspace/local-store";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The last designs opened in this browser, on the menu.
 *
 * Every story seeds a real repository, as the workspace stories do, because the panel reads the
 * disk and a stub of the reading would test the cell and not the reading. Each story has its own
 * workspace so one story's design is not the next one's.
 */
const meta = {
  title: "App/ContinuePanel",
  component: ContinuePanel,
  tags: ["autodocs"],
} satisfies Meta<typeof ContinuePanel>;

export default meta;

type Story = StoryObj<typeof meta>;

const AUTHOR = { name: "Ada Lovelace", email: "ada@example.com" };
const OPENED_AT_MS = 1_700_000_000_000;

/** One design in its own repository, opened `ageMinutes` before the others. */
const seedOpened = async (store: LocalStore, design: string, ageMinutes: number) => {
  const { workspaceId } = store;
  await initRepository(workspaceId, design);
  await writeFile(
    workspaceId,
    design,
    `${design}.design.yaml`,
    `schema: kzkt/design@1\ntitle: ${design}\n`,
  );
  await commit(workspaceId, design, `Add ${design}`, AUTHOR);
  writeRecentDesign(workspaceId, design, design, OPENED_AT_MS - ageMinutes * 60_000);
};

/** A browser that has opened nothing. The panel says so and keeps its height. */
export const Empty: Story = {
  args: {
    stores: [{ workspaceId: "story-continue-empty", addressSegment: "ada" }],
    allDesignsHref: "/designs",
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("No designs yet. Start one below.")).toBeVisible();
    await expect(canvas.getByRole("link", { name: "All designs" })).toHaveAttribute(
      "href",
      "/designs",
    );
  },
};

/** The three most recent, newest first, though four were opened. */
export const ThreeDesigns: Story = {
  args: {
    stores: [toAccountStore({ accountId: "story-continue-three", login: "ada" })],
    allDesignsHref: "/designs",
  },
  beforeEach: async ({ args }) => {
    const [store] = args.stores;
    if (store === undefined) return;
    await seedOpened(store, "checkout", 0);
    await seedOpened(store, "payments", 60);
    await seedOpened(store, "feed", 120);
    await seedOpened(store, "oldest", 600);
  },
  play: async ({ canvas }) => {
    const cells = await canvas.findAllByRole("listitem");
    await expect(cells).toHaveLength(3);
    await expect(cells[0]).toHaveTextContent("checkout");
    await expect(cells[0]).toHaveTextContent("My local designs");
    await expect(canvas.queryByText("oldest")).toBeNull();
  },
};

/** A visitor's session reads the shared store and nothing else. */
export const SharedOnly: Story = {
  args: {
    stores: [SHARED_STORE],
    allDesignsHref: "/designs/local/public",
  },
  beforeEach: async () => {
    await seedOpened(SHARED_STORE, "shared-checkout", 0);
  },
  play: async ({ canvas }) => {
    const cell = await canvas.findByRole("link", { name: /shared-checkout/ });
    await expect(cell).toHaveTextContent("Shared in this browser");
    await expect(cell).toHaveAttribute("href", "/designs/local/public/shared-checkout");
  },
};
