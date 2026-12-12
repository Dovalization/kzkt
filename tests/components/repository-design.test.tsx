import "fake-indexeddb/auto";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type * as RemoteModule from "@/workspace/storage/remote";

/** A file this build refuses: one from before the current format. */
const UNREADABLE_TEXT = "schema: sdc/design@7\n";

vi.mock("next/navigation", () => ({
  usePathname: () => "/designs/acme/infra/checkout",
  useRouter: () => ({ replace: vi.fn(), refresh: () => {}, push: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/canvas/workspace", () => ({
  Workspace: () => <p>board</p>,
}));

vi.mock("@/workspace/storage/recent", () => ({ rememberOpen: vi.fn() }));
vi.mock("@/components/designs/save-as-file", () => ({ saveAsFile: vi.fn() }));

// Only the wire is stubbed: the clone writes a commit whose design file does not parse.
vi.mock("@/workspace/storage/remote", async (importActual) => ({
  ...(await importActual<typeof RemoteModule>()),
  cloneRepository: async (workspaceId: string, id: string, _origin: unknown, branch: string) => {
    const { writeRef } = await import("isomorphic-git");
    const { getWorkspaceFilesystem } = await import("@/workspace/storage/filesystem");
    const { commit } = await import("@/workspace/storage/history");
    const { initRepository, writeFile } = await import("@/workspace/storage/working-tree");

    await initRepository(workspaceId, id);
    await writeFile(workspaceId, id, "infra/checkout.design.yaml", UNREADABLE_TEXT);
    const oid = await commit(workspaceId, id, "Add checkout", {
      name: "Ada",
      email: "ada@example.com",
    });
    await writeRef({
      fs: getWorkspaceFilesystem(workspaceId),
      dir: `/${id}`,
      ref: `refs/remotes/origin/${branch}`,
      value: oid ?? "",
      force: true,
    });
  },
  fetchRemote: async () => undefined,
}));

import { saveAsFile } from "@/components/designs/save-as-file";
import { RepositoryDesign } from "@/components/workspace/repository-design";

describe("a design with a remote whose file does not parse", () => {
  it("says why, and offers the file, rather than calling the repository unreachable", async () => {
    render(
      <RepositoryDesign
        workspaceId="repository-design-unreadable"
        repositoryId="acme-infra"
        origin={{ gitProvider: "github", host: "github.com", projectPath: "acme/infra" }}
        designPath="infra/checkout.design.yaml"
        design="infra/checkout"
        defaultBranch="main"
        author={{ name: "Ada", email: "ada@example.com" }}
        account={null}
      />,
    );

    expect(
      await screen.findByText("infra/checkout.design.yaml in acme/infra could not be read."),
    ).toBeVisible();
    expect(screen.getByText(/from before kzkt\/design@1/)).toBeVisible();
    expect(screen.queryByText("acme/infra could not be read.")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Download the file" }));
    expect(saveAsFile).toHaveBeenCalledWith(UNREADABLE_TEXT, "checkout.design.yaml");
  });
});
