import { expect } from "storybook/test";

import { RepositoryList } from "@/components/git-provider/repository-list";

import type { ProviderRepository } from "@/git-provider/port";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * What one connection can read, and the three different ways it can read
 * nothing.
 *
 * Nothing has three causes and each sends somebody somewhere else: a GitHub
 * connection that never installed needs the second consent screen, a provider
 * whose credential was rejected needs a reconnect, and one granted on zero
 * repositories needs somebody to go back and pick some. A single "no
 * repositories" would answer none of them.
 */
const meta = {
  title: "App/RepositoryList",
  component: RepositoryList,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="w-[560px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof RepositoryList>;

export default meta;

type Story = StoryObj<typeof meta>;

const repository = (projectPath: string, over: Partial<ProviderRepository> = {}) =>
  ({
    repository: { gitProvider: "github", host: "github.com", projectPath },
    defaultBranch: "main",
    isPrivate: false,
    ...over,
  }) satisfies ProviderRepository;

export const Default: Story = {
  args: {
    store: { workspaceId: "story", addressSegment: "ada" },
    standing: {
      kind: "ready",
      repositories: [
        repository("acme/platform"),
        repository("acme/checkout", { isPrivate: true }),
        repository("octocat/hello-world", { defaultBranch: "master" }),
      ],
    },
    canChooseRepositories: true,
    gitProvider: "github",
    host: "github.com",
  },
  play: async ({ canvas }) => {
    // Also where some repositories are chosen: it is the way to add one.
    await expect(
      canvas.getByRole("link", { name: "Choose repositories on GitHub" }),
    ).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/connect\/github\/repositories\?host=github\.com&returnTo=/),
    );
  },
};

/** A connection of a provider that this deployment has no client for. A reconnect is refused. */
export const NotOnThisDeployment: Story = {
  args: {
    store: { workspaceId: "story", addressSegment: "ada" },
    standing: { kind: "not-served" },
    canChooseRepositories: false,
    gitProvider: "github",
    host: "github.com",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/not available on this deployment/i)).toBeVisible();
    expect(canvas.queryByRole("link")).toBeNull();
  },
};

/**
 * A GitLab project path, which is why a repository is not `{ owner, repo }`.
 *
 * ADR-028: GitLab projects nest arbitrarily deep, so a two-part
 * identifier is a GitHub assumption. The row splits the last segment off for
 * emphasis and keeps the whole chain in front of it.
 */
export const NestedProjectPath: Story = {
  args: {
    ...Default.args,
    standing: {
      kind: "ready",
      repositories: [
        {
          repository: {
            gitProvider: "gitlab",
            host: "git.acme.test",
            projectPath: "acme/platform/infra/topology",
          },
          defaultBranch: "main",
          isPrivate: true,
        },
      ],
    },
    gitProvider: "gitlab",
    host: "git.acme.test",
    canChooseRepositories: false,
  },
  play: async ({ canvas }) => {
    expect(canvas.queryByRole("link", { name: /choose repositories/i })).toBeNull();
  },
};

/**
 * Connected, and the second consent has not happened.
 *
 * The state every GitHub user starts in, and the one that must not read as "not
 * connected" — that would be false and would send them to reconnect rather than
 * to install.
 */
export const NeedsInstall: Story = {
  args: {
    store: { workspaceId: "story", addressSegment: "ada" },
    standing: { kind: "nothing-chosen" },
    canChooseRepositories: true,
    gitProvider: "github",
    host: "github.com",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: /choose repositories/i })).toBeVisible();
    await expect(canvas.getByText(/choose which repositories KZKT may use/i)).toBeVisible();
  },
};

/** Nothing in the list, and no page to choose on: an OAuth App, or a provider with no such step. */
export const NothingToChooseOn: Story = {
  args: {
    store: { workspaceId: "story", addressSegment: "ada" },
    standing: { kind: "nothing-chosen" },
    canChooseRepositories: false,
    gitProvider: "github",
    host: "github.com",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/no repositories came back/i)).toBeVisible();
    expect(canvas.queryByRole("link")).toBeNull();
  },
};

export const CredentialRejected: Story = {
  args: {
    store: { workspaceId: "story", addressSegment: "ada" },
    standing: { kind: "refused" },
    canChooseRepositories: true,
    gitProvider: "github",
    host: "github.com",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/refused this connection/i)).toBeVisible();
    // The install link must NOT be offered here: it is the wrong remedy, and
    // offering it is exactly what sent somebody to the wrong screen.
    await expect(canvas.getByRole("link", { name: "Reconnect GitHub" })).toBeVisible();
    expect(canvas.queryByRole("link", { name: /choose repositories/i })).toBeNull();
  },
};

/**
 * The provider could not answer, which is nobody's fault and not durable.
 *
 * Distinct from a rejection because the connection is fine — telling somebody to
 * reconnect over a rate limit would be as wrong as the bug this replaced.
 */
export const ProviderUnavailable: Story = {
  args: {
    store: { workspaceId: "story", addressSegment: "ada" },
    standing: { kind: "no-answer" },
    canChooseRepositories: true,
    gitProvider: "github",
    host: "github.com",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/could not be reached/i)).toBeVisible();
    expect(canvas.queryByRole("link")).toBeNull();
  },
};
