import { expect } from "storybook/test";

import { RepositoryList } from "@/components/git-provider/repository-list";

import type { RepositorySummary } from "@/git-provider/port";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * What one connection can read, and the three different ways it can read
 * nothing.
 *
 * Nothing has three causes and each sends somebody somewhere else: a GitHub
 * connection that never installed needs the second consent screen, a provider
 * with no adapter needs Phase 43, and an installation granted on zero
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

const repository = (projectPath: string, over: Partial<RepositorySummary> = {}) =>
  ({
    repository: { gitProvider: "github", host: "github.com", projectPath },
    defaultBranch: "main",
    isPrivate: false,
    ...over,
  }) satisfies RepositorySummary;

const INSTALL_URL = "https://github.com/apps/kzkt/installations/new";

export const Default: Story = {
  args: {
    repositories: [
      repository("acme/platform"),
      repository("acme/checkout", { isPrivate: true }),
      repository("octocat/hello-world", { defaultBranch: "master" }),
    ],
    capability: "repos",
    installUrl: INSTALL_URL,
    isReadable: true,
    providerName: "GitHub",
  },
};

/**
 * A GitLab project path, which is why a repository is not `{ owner, repo }`.
 *
 * `docs/GIT-NATIVE.md`: GitLab projects nest arbitrarily deep, so a two-part
 * identifier is a GitHub assumption. The row splits the last segment off for
 * emphasis and keeps the whole chain in front of it.
 */
export const NestedProjectPath: Story = {
  args: {
    ...Default.args,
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
    providerName: "GitLab",
    installUrl: undefined,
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
    repositories: [],
    capability: "identity",
    installUrl: INSTALL_URL,
    isReadable: true,
    providerName: "GitHub",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: /choose repositories/i })).toBeVisible();
    await expect(canvas.getByText(/separate step/i)).toBeVisible();
  },
};

/**
 * Installed, and granted access to nothing.
 *
 * Different from the one above and it says so: the consent screen happened, so
 * pointing at it again would be pointing at a completed step. What is missing
 * is a repository selection.
 */
export const InstalledOnNothing: Story = {
  args: {
    repositories: [],
    capability: "repos",
    installUrl: INSTALL_URL,
    isReadable: true,
    providerName: "GitHub",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/no repositories came back/i)).toBeVisible();
  },
};

/**
 * A connection this app cannot read yet, which is not a broken connection.
 *
 * Holding a GitLab credential is a thing Phase 29.5 built on purpose; speaking
 * GitLab's API is Phase 43. The sentence has to say that without implying the
 * user did something wrong.
 */
export const NoAdapterYet: Story = {
  args: {
    repositories: [],
    capability: "repos",
    installUrl: undefined,
    isReadable: false,
    providerName: "GitLab",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/not built yet/i)).toBeVisible();
    // No install button: there is nothing about this state a consent screen fixes.
    expect(canvas.queryByRole("link")).toBeNull();
  },
};
