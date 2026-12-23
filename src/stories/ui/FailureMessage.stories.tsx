import { expect } from "storybook/test";

import { Button } from "@/components/ui/button";
import { FailureMessage } from "@/components/ui/failure-message";
import { AppFailure } from "@/shared/errors/app-failure";
import { toAppError } from "@/shared/errors/to-app-error";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Why the action of a window failed, above its buttons.
 *
 * The line under it is the status that the Git provider gave, or else what was said. Where neither
 * says more than the message, there is no line. "Copy details" copies all of it, with our own code for
 * the error, the version and the browser.
 */
const meta = {
  title: "UI/FailureMessage",
  component: FailureMessage,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="w-88 bg-popover">
        <Story />
      </div>
    ),
  ],
  args: { title: "Could not create the design" },
} satisfies Meta<typeof FailureMessage>;

export default meta;

type Story = StoryObj<typeof meta>;

const GITHUB = { gitProviderName: "GitHub" };

const answerOf = (statusCode: number, response: string) =>
  toAppError(
    { code: "HttpError", data: { statusCode, response, isFromGitProvider: true } },
    GITHUB,
  );

export const WithAStatus: Story = {
  args: { error: answerOf(503, "No server is currently available to service your request.") },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("503 Service Unavailable");
    await expect(canvas.getByRole("button", { name: "Copy details" })).toBeVisible();
  },
};

export const WithAStep: Story = {
  args: {
    error: answerOf(401, "Invalid username or token."),
    action: (
      <Button variant="outline" size="sm">
        Reconnect GitHub
      </Button>
    ),
  },
};

/** No status, so the line has the words of the Git provider. They take two lines, and then they are cut. */
export const WithLongWords: Story = {
  args: {
    error: toAppError(
      {
        code: "GitPushError",
        data: {
          prettyDetails:
            "\n  - refs/heads/main: push declined due to repository rule violations. Changes must be made through a pull request, and 2 of 2 required status checks are expected.",
        },
      },
      GITHUB,
    ),
  },
  play: async ({ canvas }) => {
    const message = canvas.getByRole("alert");
    await expect(message.scrollWidth).toBeLessThanOrEqual(message.clientWidth);
    await expect(canvas.getByRole("button", { name: "Copy details" })).toBeVisible();
  },
};

export const Unexpected: Story = {
  args: {
    error: toAppError(new TypeError("Cannot read properties of undefined (reading 'params')")),
  },
};

/** The message says it all, so there is no line. */
export const WithNothingToAdd: Story = {
  args: { error: toAppError(new AppFailure("no-network")) },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("button", { name: "Copy details" })).toBeNull();
  },
};
