import { expect, userEvent, waitFor } from "storybook/test";

import { NewLocalDesign } from "@/components/workspace/new-local-design";
import { readRepositories } from "@/workspace/storage/workspace";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Starting a design that lives in this browser and nowhere else.
 *
 * **The one thing that creates a repository with no remote.**
 * `docs/MILESTONE-32.md` decided `scratch` was a repository rather than an
 * absence and then could not reach it, because every design still arrived from
 * a provider. This is where that stops being true.
 *
 * It says what it costs beside the control rather than after it: a design with
 * no remote is durable in one browser, and somebody should know that before
 * they start rather than discover it.
 */
const meta = {
  title: "App/NewLocalDesign",
  component: NewLocalDesign,
  tags: ["autodocs"],
  args: {
    workspaceId: "story-new-local",
    author: { name: "Ada Lovelace", email: "ada@example.com" },
  },
} satisfies Meta<typeof NewLocalDesign>;

export default meta;

type Story = StoryObj<typeof meta>;

/** What it says before you press it, which is the half that is not a button. */
export const Idle: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: /new local design/i })).toBeVisible();
    await expect(canvas.getByText(/clearing this browser/i)).toBeVisible();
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
  args: { workspaceId: "story-new-local-creates" },
  play: async ({ canvas }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: /design name/i }), "Payments fan out");
    await userEvent.click(canvas.getByRole("button", { name: /new local design/i }));

    await waitFor(
      async () => {
        const [found] = await readRepositories("story-new-local-creates");
        expect(found?.designs).toEqual(["payments-fan-out"]);
        // Absent is a real state, and this is the surface that produces it.
        expect(found?.repository.remote).toBeUndefined();
      },
      { timeout: 8000 },
    );
  },
};
