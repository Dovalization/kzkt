import { expect, screen } from "storybook/test";

import { NewDesignButton } from "@/components/designs/new-design-button";

import { holdActionsPending } from "../stub-control";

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
 */
const meta = {
  title: "App/NewDesignButton",
  component: NewDesignButton,
  tags: ["autodocs"],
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

/** In flight, with the dialog's own footer button holding its width. */
export const Creating: Story = {
  beforeEach: holdActionsPending,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /new design/i }));
    await userEvent.type(await screen.findByLabelText(/name/i), "Checkout write path");
    await userEvent.click(await screen.findByRole("button", { name: /^create$/i }));

    await expect(await screen.findByText("Creating…")).toBeVisible();
  },
};

/**
 * Refused, which is what an action answers with no session — a real failure
 * `Result`, so this is the component's own error branch rather than a fixture.
 */
export const Rejected: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /new design/i }));
    await userEvent.type(await screen.findByLabelText(/name/i), "Checkout write path");
    await userEvent.click(await screen.findByRole("button", { name: /^create$/i }));

    await expect(await screen.findByText(/signed in/i)).toBeVisible();
  },
};
