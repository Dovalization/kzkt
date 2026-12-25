import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { RemoteRepositoryRows } from "@/components/git-provider/remote-repository-rows";
import { toOldRepositoryId } from "@/workspace/repository";

import type { ProviderRepository } from "@/git-provider/port";
import type { WorkspaceRepository } from "@/workspace/workspace";

const HELD = { gitProvider: "github", host: "github.com", projectPath: "acme/shared-x" } as const;
const OTHER = { ...HELD, projectPath: "acme/shared_x" } as const;

const clone = vi.hoisted(() => ({ found: [] as WorkspaceRepository[] }));
vi.mock("@/workspace/storage/workspace", () => ({
  readRepositories: () => Promise.resolve(clone.found),
  removeClosedRepository: () => Promise.resolve(),
}));

const toSummary = (repository: ProviderRepository["repository"]): ProviderRepository => ({
  repository,
  defaultBranch: "the default branch",
  isPrivate: false,
});

describe("a repository in the list of a connection", () => {
  it("shows the clone of its own address, in whatever folder it is", async () => {
    clone.found = [
      {
        repository: { id: toOldRepositoryId(HELD), name: HELD.projectPath },
        origin: HELD,
        designs: ["plan"],
        branch: "the branch here",
        changedFileCount: 0,
        commitsAhead: 0,
        isReadable: true,
      },
    ];
    const store = { workspaceId: "ada", addressSegment: "ada" };
    render(
      <RemoteRepositoryRows store={store} repositories={[toSummary(HELD), toSummary(OTHER)]} />,
    );

    expect(await screen.findAllByText("the branch here")).toHaveLength(1);
    expect(screen.getAllByText("the default branch")).toHaveLength(1);
  });
});
