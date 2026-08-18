import { EmailSignInForm } from "@/components/auth/email-sign-in-form";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The magic-link half of signing in.
 *
 * Two providers exist — GitHub OAuth and this — and the second one is what
 * makes a second account possible without a second GitHub account. With Resend
 * unconfigured the link prints to the dev console, which is how the
 * collaboration work was tested at all.
 *
 * The error line renders from `useActionState`, so it needs a real submit to
 * appear. Storybook has no server, so the submit here resolves to nothing —
 * the idle state is the honest one to show, and the field's own `aria-invalid`
 * styling is covered in `UI/Input`.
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
