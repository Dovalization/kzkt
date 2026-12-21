import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchPublishTargets } from "@/app/designs/actions";

import type { GitProviderConnection } from "@/git-provider/identity";

/** Where New design and Publish can send a design, over the connections of a session. */

const readCurrentConnections = vi.fn();
const listRepositories = vi.fn();

vi.mock("@/shared/infra/auth", () => ({ auth: async () => ({ user: { id: "ada" } }) }));
vi.mock("@/git-provider/storage/connections", () => ({
  readCurrentConnections: () => readCurrentConnections() as unknown,
}));
vi.mock("@/git-provider/storage/git-provider-port", () => ({
  createGitProviderPort: (connection: GitProviderConnection) => ({
    listRepositories: () => listRepositories(connection) as unknown,
  }),
}));

const connection = (gitProvider: "github" | "gitlab", host: string) => ({ gitProvider, host });

beforeEach(() => {
  listRepositories.mockReset();
  listRepositories.mockImplementation(({ gitProvider, host }: GitProviderConnection) => ({
    kind: "listed",
    repositories: [
      {
        repository: { gitProvider, host, projectPath: "acme/designs" },
        defaultBranch: "main",
        isPrivate: true,
      },
    ],
  }));
});

describe("where a design can go", () => {
  it("leaves out a provider on hold, and does not ask it for its repositories", async () => {
    readCurrentConnections.mockResolvedValue({
      github: connection("github", "github.com"),
      gitlab: connection("gitlab", "gitlab.com"),
    });

    const result = await fetchPublishTargets();

    expect(result).toMatchObject({
      success: true,
      data: { kind: "listed", targets: [{ host: "github.com" }] },
    });
    expect(listRepositories).toHaveBeenCalledTimes(1);
  });

  it("has no provider where the only connection is on hold", async () => {
    readCurrentConnections.mockResolvedValue({ gitlab: connection("gitlab", "gitlab.com") });

    expect(await fetchPublishTargets()).toMatchObject({ success: false });
    expect(listRepositories).not.toHaveBeenCalled();
  });
});
