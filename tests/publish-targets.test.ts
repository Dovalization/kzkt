import { beforeEach, describe, expect, it, vi } from "vitest";

import type { GitProviderConnection, GitProviderCredential } from "@/git-provider/identity";

/** Where New design and Publish can send a design, over the connections of a session. */

const readCurrentConnections = vi.fn();
const listRepositories = vi.fn();

vi.mock("@/shared/infra/auth", () => ({ auth: () => Promise.resolve({ user: { id: "ada" } }) }));
vi.mock("@/git-provider/storage/connections", () => ({
  readCurrentConnections: () => readCurrentConnections() as unknown,
}));
vi.mock("@/git-provider/storage/git-provider-port", () => ({
  createGitProviderPort: ({ credential }: GitProviderConnection) =>
    credential.kind === "active"
      ? { listRepositories: () => listRepositories() as unknown }
      : undefined,
}));

const connected = (credential: GitProviderCredential): Record<string, GitProviderConnection> => ({
  "github:github.com": {
    gitProvider: "github",
    host: "github.com",
    capability: "repositories",
    source: "connect",
    credential,
  },
});
const ACTIVE: GitProviderCredential = { kind: "active", accessToken: "token" };

const fetchTargets = async () => {
  const { fetchPublishTargets } = await import("@/app/designs/actions");
  const answer = await fetchPublishTargets();
  return answer.success ? answer.data : answer;
};

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("AUTH_GITHUB_ID", "client");
  vi.stubEnv("AUTH_GITHUB_SECRET", "client-value");
  vi.stubEnv("AUTH_GITHUB_APP_SLUG", "kzkt");
});

describe("where a design can go", () => {
  it("offers what this deployment connects, where nothing is connected", async () => {
    readCurrentConnections.mockResolvedValue({});
    expect(await fetchTargets()).toEqual({
      kind: "unconnected",
      connectable: [{ gitProvider: "github", host: "github.com" }],
    });
  });

  it.each(["expired", "revoked"] as const)("asks to reconnect one that is %s", async (kind) => {
    readCurrentConnections.mockResolvedValue(connected({ kind }));
    expect(await fetchTargets()).toEqual({
      kind: "unauthorized",
      refused: [{ gitProvider: "github", host: "github.com" }],
    });
  });

  it("asks to reconnect one that the provider refuses, and not one that cannot answer", async () => {
    readCurrentConnections.mockResolvedValue(connected(ACTIVE));

    listRepositories.mockResolvedValue({ kind: "unauthorized" });
    expect(await fetchTargets()).toMatchObject({ kind: "unauthorized" });
    listRepositories.mockResolvedValue({ kind: "unavailable" });
    expect(await fetchTargets()).toEqual({ kind: "unavailable" });
  });

  it("says where to choose repositories, where none is chosen", async () => {
    readCurrentConnections.mockResolvedValue(connected(ACTIVE));
    listRepositories.mockResolvedValue({ kind: "listed", repositories: [] });

    expect(await fetchTargets()).toMatchObject({
      kind: "listed",
      targets: [],
      choosable: [{ gitProvider: "github", host: "github.com" }],
    });
  });
});
