import { expect, userEvent, waitFor, within } from "storybook/test";

import { NewDesign } from "@/components/workspace/new-design";
import { readRepositories } from "@/workspace/storage/workspace";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Starting a design, and choosing where it goes.
 *
 * **The one thing that creates a repository with no remote.**
 * Phase 32 decided `scratch` was a repository rather than an
 * absence and then could not reach it, because every design still arrived from
 * a provider. This is where that stops being true.
 *
 * It says what it costs beside the field rather than after it: a design with no
 * remote is durable in one browser, and somebody should know that before they
 * start rather than discover it. Choosing a repository replaces that line with
 * the path and branch it will land on.
 *
 * **And what the browser answered, which is a different fact from what the
 * design costs.** Invariant 12 licenses browser durability on the condition
 * that a denied storage permission reaches the UI rather than being swallowed;
 * `Denied` is the story that proves it does, and it is only assertable because
 * the `StorageManager` is injectable — stubbing `navigator.storage` would leak
 * into every other story sharing this browser process.
 */

/** `--canvas-node-selected`, the colour of the current one. */
const CURRENT_CHOICE_RGB = "rgb(125, 211, 252)";

const meta = {
  title: "App/NewDesign",
  component: NewDesign,
  tags: ["autodocs"],
  args: {
    store: { workspaceId: "story-new-design", addressSegment: "ada" },
    author: { name: "Ada Lovelace", email: "ada@example.com" },
    gitProviders: [
      { gitProvider: "github", isConnected: false },
      { gitProvider: "gitlab", isConnected: false },
    ],
    /*
      A granted browser by default, so a story shows the warning only when it
      is about the warning. Omitting it falls through to the real Chromium
      these run in, whose storage policy would then decide whether an unrelated
      story renders a red line — a story passing or failing on the harness
      rather than on the component.
    */
    storage: { persisted: async () => true, persist: async () => true },
  },
} satisfies Meta<typeof NewDesign>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * Closed, which is all the page shows.
 *
 * The name, the destinations and what each one costs are behind the trigger
 * now. On the page they were four blocks of preamble above a list, describing
 * a design that did not exist yet.
 */
export const Idle: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: /new design/i })).toBeVisible();
    await expect(canvas.queryByText(/clearing this browser/i)).toBeNull();
  },
};

/**
 * A browser that granted the permission says nothing extra.
 *
 * The half that stops the warning being decoration: it has to be absent when
 * the answer is yes, or it is a line everybody learns to skip.
 */
export const Granted: Story = {
  args: { store: { workspaceId: "story-new-design-granted", addressSegment: "ada" } },
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(canvas.getByRole("button", { name: /new design/i }));

    const owner = within(canvasElement.ownerDocument.body);
    await expect(await owner.findByRole("dialog")).toBeVisible();
    await waitFor(() => {
      expect(owner.queryByText(/can clear designs that are kept only here/i)).toBeNull();
    });
  },
};

/**
 * A browser that refused it says so, before anything has been made.
 *
 * **The state that reached nothing at all until now.** `requestPersistentStorage`
 * returned a denial correctly from the day it was written and had no caller
 * outside its own test, so the invariant's "the UI has to say so" was a
 * sentence in a document. Phase 33 listed it as shipped.
 */
export const Denied: Story = {
  args: {
    store: { workspaceId: "story-new-design-denied", addressSegment: "ada" },
    storage: { persisted: async () => false, persist: async () => false },
  },
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(canvas.getByRole("button", { name: /new design/i }));

    // On the option it is about, rather than under the whole dialog: it is what
    // choosing THIS destination costs, and the others do not cost it.
    const owner = within(canvasElement.ownerDocument.body);
    await waitFor(() => {
      expect(owner.getByText(/can clear designs that are kept only here/i)).toBeVisible();
    });
  },
};

/**
 * Naming it makes a repository, a design in it, and one commit.
 *
 * Asserted against the DISK rather than against the navigation, because the
 * navigation is Next's and the repository is the deliverable: it has to exist,
 * with the design in it, before the route it pushes to could show anything.
 */
export const Creates: Story = {
  args: { store: { workspaceId: "story-new-design-creates", addressSegment: "ada" } },
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(canvas.getByRole("button", { name: /new design/i }));

    const owner = within(canvasElement.ownerDocument.body);
    const field = await owner.findByRole("textbox", { name: "Title" });
    // The window draws a name, which a person writes over.
    await waitFor(async () => {
      await expect(field).not.toHaveValue("");
    });
    await userEvent.clear(field);
    await userEvent.type(field, "Payments fan out");
    // `My local designs` is chosen by default, so this creates one without touching
    // the picker — the destination somebody can always reach.
    await userEvent.click(owner.getByRole("button", { name: /^create$/i }));

    await waitFor(
      async () => {
        const [found] = await readRepositories("story-new-design-creates");
        expect(found?.designs).toEqual(["payments-fan-out"]);
        // Absent is a real state, and this is the surface that produces it.
        expect(found?.origin).toBeUndefined();
      },
      { timeout: 8000 },
    );
  },
};

const twoRepositories: NonNullable<Parameters<typeof NewDesign>[0]["fetchTargets"]> = async () => ({
  success: true,
  data: {
    kind: "listed",
    choosable: [],
    targets: [
      {
        gitProvider: "github",
        host: "github.com",
        projectPath: "ada/designs",
        defaultBranch: "main",
        isPrivate: true,
      },
      {
        gitProvider: "gitlab",
        host: "gitlab.com",
        projectPath: "ada/platform",
        defaultBranch: "main",
        isPrivate: false,
      },
    ],
  },
});

/**
 * With nothing connected, this browser is chosen and each provider offers to connect.
 *
 * A provider is a row that cannot be chosen until it is connected, so where a design could go is
 * visible before anything is set up.
 */
export const NothingConnected: Story = {
  args: { store: { workspaceId: "story-new-design-nothing-connected", addressSegment: "ada" } },
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(canvas.getByRole("button", { name: /new design/i }));

    const owner = within(canvasElement.ownerDocument.body);
    const homes = await owner.findByRole("radiogroup", { name: "Where it goes" });
    await expect(within(homes).getAllByRole("radio")).toHaveLength(2);
    await expect(within(homes).getByRole("radio", { name: /My local designs/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(
      within(homes).getByText("Connect one to keep designs outside this browser."),
    ).toBeVisible();
    await expect(within(homes).getByRole("link", { name: "Connect GitHub" })).toHaveAttribute(
      "href",
      // The way back brings the window, with its title.
      expect.stringContaining("/connect/github?returnTo=%2Fdesigns%2Fnew%3Ftitle%3D"),
    );
    await expect(within(homes).getByRole("link", { name: "Connect GitLab" })).toBeVisible();
  },
};

/** A provider this deployment does not configure is not offered. */
export const OneProviderConfigured: Story = {
  args: {
    store: { workspaceId: "story-new-design-one-provider", addressSegment: "ada" },
    gitProviders: [{ gitProvider: "github", isConnected: false }],
  },
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(canvas.getByRole("button", { name: /new design/i }));

    const owner = within(canvasElement.ownerDocument.body);
    const homes = await owner.findByRole("radiogroup", { name: "Where it goes" });
    await expect(within(homes).getByRole("link", { name: "Connect GitHub" })).toBeVisible();
    await expect(within(homes).queryByText("GitLab")).toBeNull();
  },
};

const githubRepository: NonNullable<
  Parameters<typeof NewDesign>[0]["fetchTargets"]
> = async () => ({
  success: true,
  data: {
    kind: "listed",
    choosable: [],
    targets: [
      {
        gitProvider: "github",
        host: "github.com",
        projectPath: "ada/designs",
        defaultBranch: "main",
        isPrivate: true,
      },
    ],
  },
});

/** One provider connected: its repositories can be chosen, and the other still offers to connect. */
export const GitHubConnected: Story = {
  args: {
    store: { workspaceId: "story-new-design-github-connected", addressSegment: "ada" },
    gitProviders: [
      { gitProvider: "github", isConnected: true },
      { gitProvider: "gitlab", isConnected: false },
    ],
    fetchTargets: githubRepository,
  },
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(canvas.getByRole("button", { name: /new design/i }));

    const owner = within(canvasElement.ownerDocument.body);
    const homes = await owner.findByRole("radiogroup", { name: "Where it goes" });
    await expect(
      await within(homes).findByRole("radio", { name: /github\.com\/ada\/designs/ }),
    ).toBeVisible();
    await expect(within(homes).getAllByRole("radio")).toHaveLength(3);
    await expect(within(homes).getByRole("link", { name: "Connect GitLab" })).toBeVisible();
    await expect(within(homes).queryByText(/connect one to keep/i)).toBeNull();
  },
};

/**
 * A provider that is connected but has nowhere to write is a dim row too, with the step that
 * gives it somewhere.
 */
export const NothingToWrite: Story = {
  args: {
    store: { workspaceId: "story-new-design-nothing-to-write", addressSegment: "ada" },
    gitProviders: [
      {
        gitProvider: "github",
        isConnected: true,
        repositoryChoiceUrl: "https://github.com/apps/kzkt/installations/new",
      },
      {
        gitProvider: "gitlab",
        isConnected: true,
        repositoryChoiceUrl: "https://gitlab.com/projects/new",
      },
    ],
    fetchTargets: async () => ({
      success: true,
      data: { kind: "listed", targets: [], choosable: [] },
    }),
  },
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(canvas.getByRole("button", { name: /new design/i }));

    const owner = within(canvasElement.ownerDocument.body);
    const homes = await owner.findByRole("radiogroup", { name: "Where it goes" });
    await expect(await within(homes).findByText("No repository to write to yet")).toBeVisible();
    await expect(
      within(homes).getByRole("link", { name: "Add repositories on GitHub" }),
    ).toHaveAttribute("href", "https://github.com/apps/kzkt/installations/new");
    await expect(within(homes).getByText("No project to write to yet")).toBeVisible();
    await expect(
      within(homes).getByRole("link", { name: "Create a project on GitLab" }),
    ).toHaveAttribute("href", "https://gitlab.com/projects/new");
    await expect(within(homes).getAllByRole("radio")).toHaveLength(2);
  },
};

/** With both connected, every home is a row of one radio group, and this browser is chosen first. */
export const SeveralHomes: Story = {
  args: {
    store: { workspaceId: "story-new-design-several-homes", addressSegment: "ada" },
    gitProviders: [
      { gitProvider: "github", isConnected: true },
      { gitProvider: "gitlab", isConnected: true },
    ],
    fetchTargets: twoRepositories,
  },
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(canvas.getByRole("button", { name: /new design/i }));

    const owner = within(canvasElement.ownerDocument.body);
    const homes = await owner.findByRole("radiogroup", { name: "Where it goes" });
    const repository = await within(homes).findByRole("radio", {
      name: /github\.com\/ada\/designs/,
    });
    await expect(within(homes).getAllByRole("radio")).toHaveLength(4);
    await expect(within(homes).queryByRole("link", { name: /^Connect/ })).toBeNull();
    await expect(within(homes).getByRole("radio", { name: /My local designs/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    await userEvent.click(repository);
    await expect(repository).toHaveAttribute("aria-checked", "true");
    // Only the chosen row shows its name in the cyan of the current one, and no row has a check.
    const radios = within(homes).getAllByRole("radio");
    await expect(radios.filter((radio) => radio.querySelector(":scope > svg"))).toEqual([]);
    const cyanRows = radios.filter((radio) => {
      const name = radio.querySelector("span.truncate");
      return name !== null && getComputedStyle(name).color === CURRENT_CHOICE_RGB;
    });
    await expect(cyanRows).toEqual([repository]);

    await userEvent.keyboard("{ArrowDown}");
    await expect(
      within(homes).getByRole("radio", { name: /gitlab\.com\/ada\/platform/ }),
    ).toHaveFocus();
  },
};

/** A connection the Git provider refused lists no repository, and says how to get it back. */
export const ConnectionRefused: Story = {
  args: {
    store: { workspaceId: "story-new-design-connection-refused", addressSegment: "ada" },
    gitProviders: [{ gitProvider: "github", isConnected: true }],
    fetchTargets: async () => ({
      success: true,
      data: { kind: "unauthorized", refused: [{ gitProvider: "github", host: "github.com" }] },
    }),
  },
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(canvas.getByRole("button", { name: /new design/i }));

    const owner = within(canvasElement.ownerDocument.body);
    await expect(
      await owner.findByText(
        /GitHub refused this connection, so no repository is listed\. Reconnect to use it again\./,
      ),
    ).toBeVisible();
    await expect(owner.getByRole("link", { name: "Reconnect GitHub" })).toHaveAttribute(
      "href",
      "/connect/github?host=github.com",
    );
  },
};

/** Answers each git request as GitHub does during an outage, for the length of the story. */
const withGitHubDown = () => {
  const realFetch = window.fetch;
  window.fetch = async (input, init) => {
    const address = input instanceof Request ? input.url : input.toString();
    return address.includes("/api/git/")
      ? new Response("No server is currently available to service your request.", {
          status: 503,
          headers: { "x-answered-by": "git-provider" },
        })
      : await realFetch(input, init);
  };
  return () => {
    window.fetch = realFetch;
  };
};

/** A step that failed says why above the buttons. The title stays, and "Create" tries again. */
export const TheHostIsNotAvailable: Story = {
  args: {
    store: { workspaceId: "story-new-design-host-down", addressSegment: "ada" },
    gitProviders: [{ gitProvider: "github", isConnected: true }],
    fetchTargets: githubRepository,
  },
  beforeEach: withGitHubDown,
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(canvas.getByRole("button", { name: /new design/i }));

    const owner = within(canvasElement.ownerDocument.body);
    const field = await owner.findByRole("textbox", { name: "Title" });
    await waitFor(async () => {
      await expect(field).not.toHaveValue("");
    });
    await userEvent.keyboard("Snowy windmill");
    await userEvent.click(await owner.findByRole("radio", { name: /ada\/designs/ }));
    await userEvent.click(owner.getByRole("button", { name: "Create" }));

    const message = await owner.findByRole("alert", undefined, { timeout: 10_000 });
    await expect(message).toHaveTextContent("GitHub is not available.");
    await expect(message).toHaveTextContent("503 Service Unavailable");
    await expect(owner.getByRole("textbox", { name: "Title" })).toHaveValue("Snowy windmill");
    await expect(owner.getByRole("button", { name: "Create" })).toBeEnabled();
  },
};
