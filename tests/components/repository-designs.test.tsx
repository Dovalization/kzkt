import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { RepositoryDesigns } from "@/components/workspace/repository-designs";

const ensureClone = vi.hoisted(() => vi.fn());
vi.mock("@/workspace/storage/workspace", () => ({
  ensureClone,
  findCloneId: async () => "acme-designs",
  pullBranch: vi.fn(),
}));
vi.mock("@/workspace/storage/working-tree", () => ({
  listWorkingPaths: async () => [],
  readFile: async () => undefined,
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/designs/github.com/acme/designs",
  useSearchParams: () => new URLSearchParams(),
}));

const REPOSITORY = {
  gitProvider: "github",
  host: "github.com",
  projectPath: "acme/designs",
} as const;

describe("the designs of a repository that does not answer", () => {
  it("say what GitHub answered, and are asked for again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    ensureClone.mockRejectedValueOnce({
      code: "HttpError",
      data: { statusCode: 503, response: "Unavailable.", isFromGitProvider: true },
    });
    render(
      <RepositoryDesigns
        workspaceId="w"
        origin={REPOSITORY}
        defaultBranch="main"
        repository={REPOSITORY}
      />,
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not list the designsGitHub is not available.");
    expect(alert).toHaveTextContent("503 Service Unavailable");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("button", { name: "Pull" })).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
