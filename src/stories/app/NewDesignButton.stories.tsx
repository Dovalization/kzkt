import { expect, screen, waitFor } from "storybook/test";

import { NewDesignButton } from "@/components/designs/new-design-button";
import { readRepositories } from "@/workspace/storage/workspace";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Name a design before it exists.
 *
 * The dialog is held in local state with no prop to force it open, so every
 * story here clicks the trigger — which is also the honest route, since the
 * button and its dialog are one unit rather than two components.
 *
 * `Create` stays flat until the name is non-blank AND the rate parses to at
 * least 1. That rule is the reason this is worth a story: it is invisible in
 * the markup and immediately obvious on the page.
 *
 * **It makes a repository now rather than a row**, so the two stories that
 * covered the Server Action's states — one holding it pending, one asserting
 * the refusal a missing session produced — are gone. There is no action left to
 * hold or refuse. `Creates` replaces them and asserts the better thing: that a
 * repository exists on disk with the design in it.
 *
 * **Each story that writes gets its own workspace**, because a working copy is
 * a real git repository in IndexedDB and one story's would otherwise be the
 * next one's fixture.
 */
const meta = {
  title: "App/NewDesignButton",
  component: NewDesignButton,
  tags: ["autodocs"],
  args: {
    workspaceId: "story-new-design",
    author: { name: "Ada Lovelace", email: "ada@example.com" },
  },
} satisfies Meta<typeof NewDesignButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

/** Opened, with the traffic prefilled and the name still empty — so Create is flat. */
export const Opened: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /new design/i }));
  },
};

/**
 * Named, so the button comes alive.
 *
 * `screen` rather than `canvas` for the dialog: it portals to `<body>`, and
 * `canvas` is scoped to the story's own root element. Anything portalled —
 * dialogs, popovers, menus, toasts — is outside it.
 */
export const Ready: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /new design/i }));

    const name = await screen.findByLabelText(/name/i);
    await userEvent.type(name, "Checkout write path");
  },
};

/**
 * Named and created, asserted against the DISK.
 *
 * The navigation is Next's; the repository is the deliverable. It has to exist,
 * with the design in it and no remote, before the route this pushes to could
 * show anything.
 */
export const Creates: Story = {
  // Its own workspace: `NewDesign`'s "Creates" runs beside this one, and two
  // stories creating into one store each found the other's design.
  args: { workspaceId: "story-new-design-button-creates" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /new design/i }));
    await userEvent.type(await screen.findByLabelText(/name/i), "Checkout write path");
    await userEvent.click(await screen.findByRole("button", { name: /^create$/i }));

    await waitFor(
      async () => {
        const [found] = await readRepositories("story-new-design-button-creates");
        expect(found?.designs).toEqual(["checkout-write-path"]);
        // Absent is a real state, and this is a surface that produces it.
        expect(found?.repository.remote).toBeUndefined();
      },
      { timeout: 8000 },
    );
  },
};
