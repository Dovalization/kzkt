import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";
import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { expect, userEvent, waitFor, within } from "storybook/test";

import { Toaster } from "@/components/ui/toast";
import { DesignsTable } from "@/components/workspace/designs-table";
import { SHARED_STORE } from "@/workspace/local-store";
import { createDesignTurn, toDesignLockName } from "@/workspace/storage/design-turn";
import { commit } from "@/workspace/storage/history";
import { writeOrigin } from "@/workspace/storage/remote";
import { runInRepositoryTurn } from "@/workspace/storage/repository-turn";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The designs in this browser, one group of rows per store, under one header row.
 *
 * Every story seeds real repositories in IndexedDB, because the table reads the disk. Each story
 * has its own workspace, except the shared store: there is one per browser, and other stories leave
 * designs in it. Each store is read on its own, so a story waits for a row of each store it checks.
 */
const meta = {
  title: "App/DesignsTable",
  component: DesignsTable,
  tags: ["autodocs"],
} satisfies Meta<typeof DesignsTable>;

export default meta;

type Story = StoryObj<typeof meta>;

const AUTHOR = { name: "Ada Lovelace", email: "ada@example.com" };

/** A design in its own repository, the way New design makes one. A second run changes nothing. */
const seedDesign = async (workspaceId: string, title: string, name: string): Promise<void> => {
  const design = buildSeedDesign(() => name, title);
  const workload = buildDefaultWorkload(design.nodes[0]?.id ?? "any");
  await initRepository(workspaceId, name);
  await writeFile(
    workspaceId,
    name,
    `${name}.design.yaml`,
    toDesignText(toDesignDocument(design, workload)),
  );
  await commit(workspaceId, name, `Add design: ${title}`, AUTHOR);
};

/** A store with nothing in it: its heading says 0, and the group says so in words. */
export const NoDesigns: Story = {
  args: {
    stores: [{ workspaceId: "story-table-empty", addressSegment: "ada" }],
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("No designs here yet.")).toBeVisible();
    await expect(canvas.getByRole("link", { name: "My local designs" })).toHaveAttribute(
      "href",
      "/designs/local/ada",
    );
    await expect(canvas.getByRole("heading", { name: "My local designs" })).toBeVisible();
  },
};

/**
 * Designs in two stores, each row with the design's title, when it changed and its node count.
 * The count is "1 node" or "9 nodes", in the face and the colour of the date, so its column's
 * heading is for a screen reader only. A store's heading has no count.
 *
 * The clone is not here: a repository with a remote is listed under its host.
 */
export const Designs: Story = {
  args: {
    stores: [{ workspaceId: "story-table-mine", addressSegment: "ada" }, SHARED_STORE],
  },
  loaders: [
    async () => {
      await seedDesign("story-table-mine", "Checkout fan-out", "checkout-fan-out");
      await seedDesign("story-table-mine", "Ingest write path", "ingest-write-path");
      await seedDesign("story-table-mine", "Cloned elsewhere", "cloned-elsewhere");
      await writeOrigin("story-table-mine", "cloned-elsewhere", {
        gitProvider: "github",
        host: "github.com",
        projectPath: "acme/platform",
      });
      await seedDesign(SHARED_STORE.workspaceId, "Feed read path", "feed-read-path");
      return {};
    },
  ],
  play: async ({ canvas }) => {
    const design = await canvas.findByRole("link", { name: "Checkout fan-out" });
    await expect(design).toHaveAttribute("href", "/designs/local/ada/checkout-fan-out");
    const sharedDesign = await canvas.findByRole("link", { name: "Feed read path" });
    await expect(sharedDesign).toHaveAttribute("href", "/designs/local/public/feed-read-path");
    await expect(canvas.getByRole("heading", { name: "My local designs" })).toBeVisible();
    await expect(canvas.getByRole("columnheader", { name: "Nodes" })).toBeInTheDocument();
    const [nodeCount] = canvas.getAllByText(/^\d+ nodes?$/);
    if (!nodeCount) throw new Error("each design should have its node count");
    await expect(getComputedStyle(nodeCount).fontFamily).toBe(
      getComputedStyle(canvas.getAllByText("Just now")[0] ?? nodeCount).fontFamily,
    );
    await expect(canvas.getAllByText("Just now").length).toBeGreaterThan(0);
    await expect(canvas.queryByRole("link", { name: "Cloned elsewhere" })).toBeNull();
  },
};

/** On a store's own page, whose title names the store, the group has no heading. */
export const OneStoreWithoutHeading: Story = {
  args: {
    stores: [{ workspaceId: "story-table-own-page", addressSegment: "ada" }],
    showsStoreHeadings: false,
  },
  loaders: [
    async () => {
      await seedDesign("story-table-own-page", "Checkout fan-out", "checkout-fan-out");
      return {};
    },
  ],
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("link", { name: "Checkout fan-out" })).toBeVisible();
    await expect(canvas.queryByRole("heading")).toBeNull();
  },
};

/**
 * Removing a design that is only in this browser asks for its name, because nothing else has a
 * copy to restore it from.
 */
export const RemovingTheOnlyCopy: Story = {
  args: {
    stores: [{ workspaceId: "story-table-forget", addressSegment: "ada" }],
  },
  loaders: [
    async () => {
      await seedDesign("story-table-forget", "Checkout fan-out", "checkout-fan-out");
      return {};
    },
  ],
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(
      await canvas.findByRole("button", { name: /remove checkout-fan-out from this browser/i }),
    );

    const owner = within(canvasElement.ownerDocument.body);
    await expect(await owner.findByRole("dialog")).toBeVisible();
    await expect(owner.getByText(/the only copy/i)).toBeVisible();
    await expect(owner.getByRole("textbox")).toBeVisible();
  },
};

/**
 * A design that is open in another tab stays, and the window says where to close it. Here the story
 * has the design open itself, in the way that a tab has it.
 */
export const RemovingAnOpenDesign: Story = {
  args: {
    stores: [{ workspaceId: "story-table-open", addressSegment: "ada" }],
  },
  loaders: [
    async () => {
      await seedDesign("story-table-open", "Checkout fan-out", "checkout-fan-out");
      return {};
    },
  ],
  play: async ({ canvas, canvasElement }) => {
    const turn = createDesignTurn();
    await turn.take(
      toDesignLockName({
        workspaceId: "story-table-open",
        designPath: "checkout-fan-out.design.yaml",
      }),
      { signal: new AbortController().signal, onWaiting: () => undefined },
    );
    await userEvent.click(
      await canvas.findByRole("button", { name: /remove checkout-fan-out from this browser/i }),
    );

    const owner = within(canvasElement.ownerDocument.body);
    const words = /A design called checkout-fan-out is open in another tab\. Close it there/;
    await expect(await owner.findByText(words)).toBeVisible();
    await userEvent.type(owner.getByRole("textbox"), "checkout-fan-out");
    await expect(owner.getByRole("button", { name: "Remove" })).toBeDisabled();

    turn.release();
    await waitFor(
      async () => {
        await expect(owner.getByRole("button", { name: "Remove" })).toBeEnabled();
      },
      { timeout: 5000 },
    );
  },
};

/**
 * A removal that waits for a commit of another tab says so in its row. A design that is opened in
 * that time stays, and "Try again" removes it when it is closed.
 */
export const RemovingWhileAnotherTabWrites: Story = {
  args: {
    stores: [{ workspaceId: "story-table-waiting", addressSegment: "ada" }],
  },
  decorators: [
    (Story) => (
      <>
        <Story />
        <Toaster />
      </>
    ),
  ],
  loaders: [
    async () => {
      await seedDesign("story-table-waiting", "Checkout fan-out", "checkout-fan-out");
      return {};
    },
  ],
  play: async ({ canvas, canvasElement }) => {
    const workspaceId = "story-table-waiting";
    const designPath = "checkout-fan-out.design.yaml";
    const owner = within(canvasElement.ownerDocument.body);
    const step = { finish: () => {} };
    await userEvent.click(
      await canvas.findByRole("button", { name: /remove checkout-fan-out from this browser/i }),
    );
    await userEvent.type(owner.getByRole("textbox"), "checkout-fan-out");
    await waitFor(async () => {
      await expect(owner.getByRole("button", { name: "Remove" })).toBeEnabled();
    });
    const theirStep = runInRepositoryTurn(
      workspaceId,
      "checkout-fan-out",
      () =>
        new Promise<void>((resolve) => {
          step.finish = resolve;
        }),
    );
    await userEvent.click(owner.getByRole("button", { name: "Remove" }));
    await expect(await canvas.findByText("Removing…")).toBeVisible();

    const turn = createDesignTurn();
    await turn.take(toDesignLockName({ workspaceId, designPath }), {
      signal: new AbortController().signal,
      onWaiting: () => undefined,
    });
    step.finish();
    await theirStep;
    const tryAgain = await owner.findByRole("button", { name: "Try again" });
    await expect(owner.getAllByText(/is open in another tab/)).not.toEqual([]);
    await expect(canvas.getByRole("link", { name: "Checkout fan-out" })).toBeVisible();

    turn.release();
    await userEvent.click(tryAgain);
    await expect(await canvas.findByText("No designs here yet.")).toBeVisible();
  },
};
