import { expect, userEvent, waitFor, within } from "storybook/test";

import { WorkspaceList } from "@/components/workspace/workspace-list";
import { commit } from "@/workspace/storage/history";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * What this browser is holding, and how much of it is only here.
 *
 * **The surface that answers a question nothing else can.** A design's status
 * bar says where THAT design stands; this says it for every repository at once,
 * including the ones nobody has open — which is where the risk actually lives.
 * Phase 33
 *
 * Every story seeds a real repository in IndexedDB rather than a fixture,
 * because there is nothing else to seed: the component reads the disk, and a
 * stub of `readRepositories` would test the row and not the reading. Each gets
 * its own workspace so one story's commit is not the next one's state.
 */
const meta = {
  title: "App/WorkspaceList",
  component: WorkspaceList,
  tags: ["autodocs"],
} satisfies Meta<typeof WorkspaceList>;

export default meta;

type Story = StoryObj<typeof meta>;

const DESIGN = "systems/checkout.design.yaml";
const TEXT = "schema: kzkt/design@1\ntitle: Checkout\n";
const AUTHOR = { name: "Ada Lovelace", email: "ada@example.com" };

/**
 * A repository that lives only in this browser.
 *
 * No `writeOrigin`, which is the whole of what makes it local: the list shows
 * exactly the repositories with nowhere else to be.
 */
const seedLocal = async (workspaceId: string, id: string, designPath = DESIGN) => {
  await initRepository(workspaceId, id);
  await writeFile(workspaceId, id, designPath, TEXT);
  await commit(workspaceId, id, "Add design", AUTHOR);
};

/**
 * Nothing that lives only here, which renders nothing at all.
 *
 * **The section is absent rather than empty**, and that is the change this
 * story exists to pin. Every repository with a remote is listed under its host
 * now, so this one holds only designs made in this browser — and a heading over
 * an empty rule would promise a place that does not exist yet. Making a design
 * is on the page's own heading, which is why nothing here depends on it.
 */
export const Empty: Story = {
  args: { store: { workspaceId: "story-workspace-empty", addressSegment: "ada" } },
  play: async ({ canvas }) => {
    // Waited for rather than sampled: the section renders its own heading over
    // a skeleton while the disk is being read, and only disappears once the
    // answer is in. Asserting immediately would catch the loading state.
    await waitFor(() => {
      expect(canvas.queryByText("My local designs")).toBeNull();
    });
  },
};

/** A store that the page always lists, as it lists the shared one, says that it is empty. */
export const EmptyWithText: Story = {
  args: {
    store: { workspaceId: "story-workspace-empty-listed", addressSegment: "ada" },
    emptyText: "Nothing shared in this browser.",
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Nothing shared in this browser.")).toBeVisible();
    await expect(canvas.getByRole("link", { name: "My local designs" })).toHaveAttribute(
      "href",
      "/designs/local/ada",
    );
  },
};

/**
 * Two repositories that live only here, each with its own state.
 *
 * **Seeded WITHOUT an origin**, which is what makes them appear at all: a
 * repository with a remote belongs to its host's list, and this one shows what
 * nothing else covers. `asCloned` records an origin, so these are built the way
 * `scratch` builds one.
 *
 * The second has a commit that has not travelled and an edit that has not been
 * committed, and it says both: `main*` for the tree, `↑1` for the commit. A
 * single state word would have to pick one, which is the reason the status bar
 * carries two marks and this carries the same two.
 */
export const SeveralRepositories: Story = {
  args: { store: { workspaceId: "story-workspace-several", addressSegment: "ada" } },
  loaders: [
    async () => {
      const workspaceId = "story-workspace-several";
      await seedLocal(workspaceId, "acme-platform", "systems/platform.design.yaml");
      await seedLocal(workspaceId, "acme-checkout");

      await writeFile(workspaceId, "acme-checkout", DESIGN, `${TEXT}# a change\n`);
      await commit(workspaceId, "acme-checkout", "raise capacity", AUTHOR);
      await writeFile(workspaceId, "acme-checkout", DESIGN, `${TEXT}# and another\n`);
      return {};
    },
  ],
  play: async ({ canvas }) => {
    await waitFor(async () => {
      // A repository with no remote is called by the name of its design.
      await expect(canvas.getAllByText("systems/platform")[0]).toBeVisible();
      await expect(canvas.getAllByText("systems/checkout")[0]).toBeVisible();
    });

    // Both facts, on the repository nobody has open. This is the whole point of
    // the page: unpushed work is visible without opening the design it is in.
    await expect(canvas.getByText("main*")).toBeVisible();
    await expect(canvas.getByText("1")).toBeVisible();
  },
};

/**
 * A repository with no remote, which is a LOUD state rather than a quiet one.
 *
 * Phase 32's risk section asks for this by name: a repository
 * with nowhere to push is the case where clearing this browser's storage loses
 * the work outright.
 *
 * **This story asserted the opposite until 2026-08-26, and that is why the bug
 * survived.** It fixed the design being named WITHOUT a link, which was correct
 * while `scratch` had no route and became a dead end the moment it got one — the
 * only way to a local design was to create one, and navigating away lost it. An
 * assertion that something is absent goes stale silently: it keeps passing after
 * the reason for the absence is gone.
 */
export const NoRemote: Story = {
  args: { store: { workspaceId: "story-workspace-scratch", addressSegment: "ada" } },
  loaders: [
    async () => {
      const workspaceId = "story-workspace-scratch";
      await initRepository(workspaceId, "scratch");
      await writeFile(workspaceId, "scratch", DESIGN, TEXT);
      await commit(workspaceId, "scratch", "start something", AUTHOR);
      return {};
    },
  ],
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("No remote")).toBeVisible();

    // Addressed by the store and the design's name, because a repository with no remote has no
    // host and project path. The workspace id never appears in a URL. ADR-047
    const design = await canvas.findByRole("link", { name: "systems/checkout" });
    await expect(design).toHaveAttribute("href", "/designs/local/ada/systems/checkout");
  },
};

/**
 * Taking one out of this browser, and the warning that depends on what is here.
 *
 * **The warning is about what has no other copy, not about the act.** A
 * repository with a remote and nothing outstanding is a clone of something that
 * still exists; one with no remote is the only copy there is. Only the second
 * asks for the name typed out, which is what `confirmPhrase` is for —
 * "requiring it is a judgement about what is recoverable."
 */
export const RemovingTheOnlyCopy: Story = {
  args: { store: { workspaceId: "story-workspace-forget", addressSegment: "ada" } },
  loaders: [
    async () => {
      const workspaceId = "story-workspace-forget";
      await initRepository(workspaceId, "scratch");
      await writeFile(workspaceId, "scratch", DESIGN, TEXT);
      await commit(workspaceId, "scratch", "start something", AUTHOR);
      return {};
    },
  ],
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /remove systems\/checkout/i }));

    const owner = within(canvasElement.ownerDocument.body);
    await expect(await owner.findByRole("dialog")).toBeVisible();
    await expect(owner.getByText(/the only copy/i)).toBeVisible();

    // Nothing to restore it from, so the name has to be typed rather than
    // clicked past.
    await expect(owner.getByRole("textbox")).toBeVisible();
  },
};
