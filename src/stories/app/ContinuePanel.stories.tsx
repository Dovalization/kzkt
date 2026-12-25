import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { expect, waitFor } from "storybook/test";

import { buildDesignFile } from "@/components/canvas/design-file";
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
const LONG_TITLE =
  "Checkout, payment through a queue with a second consumer and a dead letter queue";

/** A design file that parses, with this title. */
const fileTitled = (title: string): string => {
  const design = { ...buildSeedDesign(() => crypto.randomUUID()), title };
  return buildDesignFile(design, buildDefaultWorkload(design.nodes[0]?.id ?? ""));
};

/** A design file with this title and description. */
const fileDescribed = (title: string, description: string): string => {
  const design = {
    ...buildSeedDesign(() => crypto.randomUUID()),
    title,
    meta: { description },
  };
  return buildDesignFile(design, buildDefaultWorkload(design.nodes[0]?.id ?? ""));
};

/** One design in its own repository, opened `ageMinutes` before the others. */
const seedOpened = async (
  store: LocalStore,
  design: string,
  ageMinutes: number,
  text = fileTitled(design),
) => {
  const { workspaceId } = store;
  await initRepository(workspaceId, design);
  await writeFile(workspaceId, design, `${design}.design.yaml`, text);
  await commit(workspaceId, design, `Add ${design}`, AUTHOR);
  writeRecentDesign(workspaceId, design, design, OPENED_AT_MS - ageMinutes * 60_000);
};

/** Designs on the disk and no history of opens, as after another account: they are listed. */
export const NoHistory: Story = {
  args: {
    stores: [{ workspaceId: "story-continue-no-history", addressSegment: "ada" }],
    allDesignsHref: "/designs",
  },
  loaders: [
    async () => {
      const workspaceId = "story-continue-no-history";
      await initRepository(workspaceId, "kept");
      await writeFile(workspaceId, "kept", "kept.design.yaml", fileTitled("A kept design"));
      await commit(workspaceId, "kept", "Add kept", AUTHOR);
      return {};
    },
  ],
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("link", { name: /A kept design/ })).toBeVisible();
  },
};

/** A browser with no design: there is nothing to continue, so there is no panel. */
export const Empty: Story = {
  args: {
    stores: [{ workspaceId: "story-continue-empty", addressSegment: "ada" }],
    allDesignsHref: "/designs",
  },
  play: async ({ canvas }) => {
    await waitFor(async () => {
      await expect(canvas.queryByRole("heading", { name: "Continue" })).toBeNull();
    });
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
    await seedOpened(store, "checkout", 0, fileTitled("Checkout, with timeouts"));
    await seedOpened(store, "payments", 60, fileTitled("Payments gateway"));
    await seedOpened(store, "feed", 120, fileTitled("Feed read path"));
    await seedOpened(store, "oldest", 600, fileTitled("The oldest"));
  },
  play: async ({ canvas }) => {
    const cells = await canvas.findAllByRole("listitem");
    await expect(cells).toHaveLength(3);
    await waitFor(() => expect(cells[0]).toHaveTextContent("Checkout, with timeouts"));
    await expect(cells[0]).toHaveTextContent("My local designs");
    await expect(cells[1]).toHaveTextContent("Payments gateway");
    await expect(canvas.queryByText("The oldest")).toBeNull();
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

/** A design with no title, and one whose file does not parse, are named by their files. */
export const NamedByTheFile: Story = {
  args: {
    stores: [toAccountStore({ accountId: "story-continue-file-name", login: "ada" })],
    allDesignsHref: "/designs",
  },
  beforeEach: async ({ args }) => {
    const [store] = args.stores;
    if (store === undefined) return;
    await seedOpened(store, "untitled", 0, fileTitled(""));
    await seedOpened(store, "broken", 60, "schema: kzkt/design@1\ntitle: [unclosed\n");
  },
  play: async ({ canvas }) => {
    const cells = await canvas.findAllByRole("listitem");
    await expect(cells).toHaveLength(2);
    // Give the titles time to arrive: a name that is still the name afterwards is the fallback.
    await new Promise((resolve) => setTimeout(resolve, 500));
    await expect(cells[0]).toHaveTextContent("untitled");
    await expect(cells[1]).toHaveTextContent("broken");
    await expect(cells[1]).toHaveTextContent("This design cannot be read");
  },
};

/**
 * The description of a design stands under its title while the card has the keyboard focus, and
 * the place it is kept is named beside its icon.
 */
export const DescriptionWithTheFocus: Story = {
  args: {
    stores: [toAccountStore({ accountId: "story-continue-description", login: "ada" })],
    allDesignsHref: "/designs",
  },
  beforeEach: async ({ args }) => {
    const [store] = args.stores;
    if (store === undefined) return;
    await seedOpened(
      store,
      "search",
      0,
      fileDescribed("Search rebuild", "Can the cache go in front?"),
    );
  },
  play: async ({ canvas, userEvent }) => {
    const card = await canvas.findByRole("link", { name: /Search rebuild/ });
    const description = await canvas.findByText("Can the cache go in front?");
    await expect(description).toHaveStyle({ opacity: "0" });

    await userEvent.tab();
    await userEvent.tab();
    await expect(card).toHaveFocus();
    await waitFor(() => expect(description).toHaveStyle({ opacity: "1" }));
    await waitFor(() =>
      expect(document.querySelector('[data-slot="tooltip-content"]')).toHaveTextContent(
        "My local designs",
      ),
    );
  },
};

/** A title that its card cuts is read whole while the card has the focus. */
export const ALongTitleWithTheFocus: Story = {
  args: {
    stores: [toAccountStore({ accountId: "story-continue-long", login: "ada" })],
    allDesignsHref: "/designs",
  },
  beforeEach: async ({ args }) => {
    const [store] = args.stores;
    if (store === undefined) return;
    await seedOpened(store, "long", 0, fileTitled(LONG_TITLE));
  },
  play: async ({ canvas, userEvent }) => {
    const title = await canvas.findByText(LONG_TITLE);
    await expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);

    await userEvent.tab();
    await userEvent.tab();
    await waitFor(() => expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth));
  },
};
