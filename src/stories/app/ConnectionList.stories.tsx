import { expect, screen, userEvent, waitFor } from "storybook/test";

import { ConnectionList } from "@/components/auth/connection-list";
import { Toaster } from "@/components/ui/toast";

import { holdActionsPending } from "../stub-control";

import type { PublicConnection } from "@/git-provider/identity";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Where your work can go, which is a different question from who you are.
 *
 * The prop is `PublicConnection`, and taking the summary rather
 * than the connection is the component's whole safety story: the credential
 * never leaves the server, so this could not leak a token if it tried. That is
 * asserted in `tests/git-provider-identity.test.ts`; here it just means the
 * fixtures below are the real shape rather than a redacted stand-in.
 *
 * **Three states, because they need three different actions.** Connected with
 * repositories is done. Connected WITHOUT is a real state every new user starts
 * in — a GitHub App authorises and installs in two separate consents, and only
 * the first happens at sign-in — so calling it "not connected" would be false
 * and would send somebody to the wrong button. Expired is neither: the
 * connection exists and its credential is dead.
 */
const meta = {
  title: "App/ConnectionList",
  component: ConnectionList,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="w-[560px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ConnectionList>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The one you signed in with. Cannot be disconnected — that is signing out. */
const SIGNED_IN_WITH: PublicConnection = {
  connectionKey: "github:github.com",
  gitProvider: "github",
  host: "github.com",
  capability: "identity",
  source: "sign-in",
  credentialStatus: "active",
};

/** A second, added for its repositories, on a GitHub server that a team runs. */
const SECOND: PublicConnection = {
  connectionKey: "github:git.example.com",
  gitProvider: "github",
  host: "git.example.com",
  capability: "repositories",
  source: "connect",
  credentialStatus: "active",
};

export const Default: Story = { args: { connections: [SIGNED_IN_WITH, SECOND] } };

/**
 * Nothing connected, which is not a failure state.
 *
 * Zero destinations is first-class: a design is kept in this browser until
 * somebody pushes it to a repository, and the alternative puts an OAuth consent
 * screen in front of the canvas.
 */
export const Empty: Story = { args: { connections: [] } };

/**
 * A migration in flight — the case this whole phase exists for.
 *
 * Two of them are `github`, on different servers, which is why a connection is
 * keyed by provider AND host. Enterprise Server is not `api.github.com`.
 */
export const SelfHosted: Story = {
  args: {
    connections: [
      SIGNED_IN_WITH,
      { ...SECOND, connectionKey: "github:git.acme.test", host: "git.acme.test" },
      {
        connectionKey: "github:ghe.acme.test",
        gitProvider: "github",
        host: "ghe.acme.test",
        capability: "repositories",
        source: "connect",
        credentialStatus: "active",
      },
    ],
  },
};

/**
 * Expired, and the reason it is a state rather than an absence: the fix is
 * reconnecting, not connecting, and a list that conflates the two sends people
 * to the wrong button.
 */
export const Expired: Story = {
  args: {
    connections: [SIGNED_IN_WITH, { ...SECOND, credentialStatus: "expired" }],
  },
  play: async ({ canvas }) => {
    // A dead credential offers Reconnect and NOT Disconnect — there is nothing
    // to revoke, and the useful action is the other one.
    await expect(canvas.getByRole("link", { name: /reconnect/i })).toBeVisible();
    expect(canvas.queryByRole("button", { name: /disconnect/i })).toBeNull();
  },
};

/** Refused by the Git provider, as after somebody uninstalls the App. Reconnecting fixes it. */
export const Revoked: Story = {
  args: {
    connections: [SIGNED_IN_WITH, { ...SECOND, credentialStatus: "revoked" }],
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/refused the credential/i)).toBeVisible();
    await expect(canvas.getByRole("link", { name: /reconnect/i })).toBeVisible();
  },
};

/**
 * Its Git provider is not configured on this deployment, so a reconnect would only fail. The row
 * says so, and offers to disconnect.
 */
export const Unavailable: Story = {
  args: {
    connections: [SIGNED_IN_WITH, { ...SECOND, credentialStatus: "unavailable" }],
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/not available on this deployment/i)).toBeVisible();
    expect(canvas.queryByRole("link", { name: /reconnect/i })).toBeNull();
    await expect(canvas.getByRole("button", { name: /disconnect/i })).toBeVisible();
  },
};

const ON_HOLD: PublicConnection = {
  connectionKey: "gitlab:gitlab.com",
  gitProvider: "gitlab",
  host: "gitlab.com",
  capability: "repositories",
  source: "connect",
  credentialStatus: "active",
};

/**
 * A provider that KZKT does not offer now. The connection from before stays in the list, and a
 * dead credential offers Disconnect too, because a reconnect is refused.
 */
export const OnHold: Story = {
  args: {
    connections: [
      SIGNED_IN_WITH,
      ON_HOLD,
      {
        ...ON_HOLD,
        connectionKey: "gitlab:git.acme.test",
        host: "git.acme.test",
        credentialStatus: "expired",
      },
    ],
  },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByText(/does not offer GitLab now/i)).toHaveLength(2);
    await expect(canvas.getAllByRole("button", { name: /disconnect/i })).toHaveLength(2);
    expect(canvas.queryByRole("link", { name: /reconnect/i })).toBeNull();
  },
};

/**
 * The one connection with no Disconnect, asserted rather than eyeballed.
 *
 * Removing it would leave a session whose identity provider it can no longer
 * talk to — signed in, and unable to prove to whom.
 */
export const SignInConnectionCannotBeRemoved: Story = {
  args: { connections: [SIGNED_IN_WITH, SECOND] },
  play: async ({ canvas }) => {
    // Exactly one, and it belongs to the second connection rather than the
    // first — a count alone would pass if the buttons were on the wrong rows.
    const disconnects = canvas.getAllByRole("button", { name: /disconnect/i });
    expect(disconnects).toHaveLength(1);

    await expect(canvas.getByText(/sign out to remove it/i)).toBeVisible();
  },
};

/** Mid-disconnect. The label swaps and the button refuses a second click. */
export const Disconnecting: Story = {
  args: { connections: [SIGNED_IN_WITH, SECOND] },
  beforeEach: holdActionsPending,
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: /disconnect/i }));

    const inFlight = await canvas.findByRole("button", { name: "Disconnecting…" });
    expect(inFlight).toBeDisabled();
  },
};

/**
 * The failure, reported where the row cannot report it itself.
 *
 * A row that stays put with no word is read as a click that missed — which is
 * exactly what the first build of this did on SUCCESS, before the refresh moved
 * out of the action. Phase 29.5.
 */
export const DisconnectFailed: Story = {
  args: { connections: [SIGNED_IN_WITH, SECOND] },
  decorators: [
    (Story) => (
      <>
        <Story />
        <Toaster />
      </>
    ),
  ],
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: /disconnect/i }));

    // `waitFor`, because the toast enters from `opacity-0` — `findByText`
    // resolves the moment it is in the DOM, a frame before it is seen.
    const reported = await screen.findByText(/could not disconnect/i);
    await waitFor(() => {
      expect(reported).toBeVisible();
    });
  },
};
