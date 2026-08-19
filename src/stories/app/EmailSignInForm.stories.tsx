import { expect } from "storybook/test";

import { EmailSignInForm } from "@/components/auth/email-sign-in-form";

import { holdActionsPending } from "../stub-control";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The magic-link half of signing in.
 *
 * Two providers exist — GitHub OAuth and this — and the second one is what
 * makes a second account possible without a second GitHub account. With Resend
 * unconfigured the link prints to the dev console, which is how the
 * collaboration work was tested at all.
 *
 * Both of `useActionState`'s other states are reachable now. `Sending` holds
 * the session stub unresolved so the action stays in flight; `Rejected` lets it
 * answer, which without a session is `unauthorized()` — a real failure
 * `Result`, so the error line renders from the component's own branch rather
 * than from a fixture. See `stories/stub-control.ts`.
 */
const meta = {
  title: "App/EmailSignInForm",
  component: EmailSignInForm,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="w-80">
        <Story />
      </div>
    ),
  ],
  args: { redirectTo: "/designs" },
} satisfies Meta<typeof EmailSignInForm>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Filled in, which is the only state a reader reaches without a server. */
export const Filled: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("textbox"), "ada@example.test");
  },
};

/** In flight: the spinner, the swapped label, and a button that cannot be pressed twice. */
export const Sending: Story = {
  beforeEach: holdActionsPending,
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("textbox"), "ada@example.test");
    await userEvent.click(canvas.getByRole("button", { name: /email me a link/i }));
    await expect(await canvas.findByText("Sending…")).toBeVisible();
  },
};
