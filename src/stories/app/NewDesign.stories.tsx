import { expect, userEvent, waitFor } from "storybook/test";

import { NewDesign } from "@/components/workspace/new-design";
import { readRepositories } from "@/workspace/storage/workspace";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Starting a design, and choosing where it goes.
 *
 * **The one thing that creates a repository with no remote.**
 * `docs/MILESTONE-32.md` decided `scratch` was a repository rather than an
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
const meta = {
  title: "App/NewDesign",
  component: NewDesign,
  tags: ["autodocs"],
  args: {
    workspaceId: "story-new-design",
    author: { name: "Ada Lovelace", email: "ada@example.com" },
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

/** What it says before you press it, which is the half that is not a button. */
export const Idle: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: /new local design/i })).toBeVisible();
    await expect(canvas.getByText(/clearing this browser/i)).toBeVisible();
  },
};

/**
 * A browser that granted the permission says nothing extra.
 *
 * The half that stops the warning being decoration: it has to be absent when
 * the answer is yes, or it is a line everybody learns to skip.
 */
export const Granted: Story = {
  args: { workspaceId: "story-new-local-granted" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: /new local design/i })).toBeVisible();
    await waitFor(() => {
      expect(canvas.queryByText(/will not promise to keep it/i)).toBeNull();
    });
  },
};

/**
 * A browser that refused it says so, before anything has been made.
 *
 * **The state that reached nothing at all until now.** `requestPersistentStorage`
 * returned a denial correctly from the day it was written and had no caller
 * outside its own test, so the invariant's "the UI has to say so" was a
 * sentence in a document. `docs/MILESTONE-33.md` listed it as shipped.
 */
export const Denied: Story = {
  args: {
    workspaceId: "story-new-local-denied",
    storage: { persisted: async () => false, persist: async () => false },
  },
  play: async ({ canvas }) => {
    await waitFor(() => {
      expect(canvas.getByText(/will not promise to keep it/i)).toBeVisible();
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
