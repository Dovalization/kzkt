import { NewDesignButton } from "@/components/designs/new-design-button";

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

/** Named, so the button comes alive. */
export const Ready: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /new design/i }));

    const dialog = await canvas.findByRole("dialog");
    const [name] = dialog.querySelectorAll("input");
    if (name) await userEvent.type(name, "Checkout write path");
  },
};
