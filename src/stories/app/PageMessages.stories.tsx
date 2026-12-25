import { expect } from "storybook/test";

import ErrorPage from "@/app/error";
import { PageLink } from "@/components/ui/page-message";
import {
  DesignMessage,
  DesignNotOpened,
  UnreadableDesign,
} from "@/components/workspace/design-message";
import { PageNotFound } from "@/components/workspace/page-not-found";
import { toAppError } from "@/shared/errors/to-app-error";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The whole page in place of what is not there or cannot be shown.
 *
 * It has the picture of a small system with the broken part in the middle, and it hangs what was
 * really said from the mark, as a mark on the board has its panel. Something that is not there has a
 * hole in the picture and no panel, because there is nothing more to say.
 */
const meta = {
  title: "App/PageMessages",
  tags: ["autodocs"],
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const REPOSITORY = {
  gitProvider: "github",
  host: "github.com",
  projectPath: "acme/designs",
} as const;

const answerOf = (statusCode: number, response: string) =>
  toAppError(
    { code: "HttpError", data: { statusCode, response, isFromGitProvider: true } },
    { gitProviderName: "GitHub" },
  );

const doNothing = () => {};

export const TheGitProviderIsNotAvailable: Story = {
  render: () => (
    <DesignNotOpened
      design="orders-and-receipts"
      error={answerOf(503, "No server is currently available to service your request.")}
      repository={REPOSITORY}
      designsHref="/designs"
      onRetry={doNothing}
    />
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: "GitHub is not available" })).toBeVisible();
    await expect(canvas.getByText("503")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Try again" })).toBeVisible();
  },
};

/** A second try would be refused in the same way, so the step is another one. */
export const TheConnectionIsRefused: Story = {
  render: () => (
    <DesignNotOpened
      design="orders-and-receipts"
      error={answerOf(401, "Invalid username or token.")}
      repository={REPOSITORY}
      designsHref="/designs"
      onRetry={doNothing}
    />
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Reconnect GitHub" })).toBeVisible();
  },
};

export const AnErrorInTheApp: Story = {
  render: () => {
    const error = new TypeError("Cannot read properties of undefined (reading 'params')");
    return <ErrorPage error={error} unstable_retry={doNothing} reset={doNothing} />;
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
    await expect(canvas.getByText("TypeError")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Report it" })).toBeVisible();
  },
};

/** The browser gets no message for an error on the server, only the number that the log has too. */
export const AnErrorOnTheServer: Story = {
  render: () => {
    const error = Object.assign(new Error("An error occurred."), { digest: "2338104527" });
    return <ErrorPage error={error} unstable_retry={doNothing} reset={doNothing} />;
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Reference: 2338104527")).toBeVisible();
  },
};

export const NothingAtTheAddress: Story = {
  parameters: { nextjs: { navigation: { pathname: "/nothing-here" } } },
  render: () => (
    <main>
      <PageNotFound session="account" />
    </main>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByText("/nothing-here")).toBeVisible();
    await expect(canvas.getByRole("link", { name: "All designs" })).toHaveAttribute(
      "href",
      "/designs",
    );
  },
};

/** A visitor has no account, so the way to their designs is the start page. */
export const NothingAtTheAddressForAVisitor: Story = {
  parameters: { nextjs: { navigation: { pathname: "/nothing-here" } } },
  render: () => (
    <main>
      <PageNotFound session="visitor" />
    </main>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "All designs" })).toHaveAttribute(
      "href",
      "/home",
    );
    await expect(canvas.queryByRole("link", { name: "Home" })).toBeNull();
  },
};

export const NoSuchDesign: Story = {
  render: () => (
    <DesignMessage
      title="Design not found"
      fault="missing"
      action={
        <PageLink href="/designs/github.com/acme/designs" isMain>
          Open repository
        </PageLink>
      }
    >
      <p>
        <b>orders-and-receipts</b> is not in <b>acme/designs</b> on main.
      </p>
      <p>It may have a new name, or be on another branch.</p>
    </DesignMessage>
  ),
};

export const AFileOfAnotherVersion: Story = {
  render: () => (
    <UnreadableDesign
      name="orders-and-receipts"
      fileName="orders-and-receipts.design.yaml"
      text="schema: sdc/design@7"
      reason="This file is from before kzkt/design@1."
    />
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Download the file" })).toBeVisible();
  },
};
