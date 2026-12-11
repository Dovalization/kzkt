import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const address = { pathname: "/designs/local/local-home/checkout" };
const router = { replace: vi.fn(), refresh: () => {}, push: () => {} };

// Next keeps the hooks in step with `history.replaceState`; here a test moves the address itself.
vi.mock("next/navigation", () => ({
  usePathname: () => address.pathname,
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/canvas/workspace", () => ({
  Workspace: ({ scene }: { scene: { design: { repository: { designPath: string } } } }) => (
    <p>board for {scene.design.repository.designPath}</p>
  ),
}));

const rememberOpen = vi.fn();
vi.mock("@/workspace/storage/recent", () => ({
  rememberOpen: (...args: unknown[]) => rememberOpen(...args),
}));

import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import { writeDesignFile } from "@/components/canvas/design-file";
import { LocalDesign } from "@/components/workspace/local-design";
import { commit } from "@/workspace/storage/history";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

const AUTHOR = { name: "Ada", email: "ada@example.com" };

describe("a local design", () => {
  it("does not open again when a rename replaces its address in place", async () => {
    const workspaceId = "local-design-address";
    const design = buildSeedDesign(() => crypto.randomUUID());
    await initRepository(workspaceId, "local-home");
    await writeFile(
      workspaceId,
      "local-home",
      "checkout.design.yaml",
      writeDesignFile(design, buildDefaultWorkload(design.nodes[0]?.id ?? "")),
    );
    await commit(workspaceId, "local-home", "Add checkout", AUTHOR);

    // A new element each time, so the second render is a real one, as a change of route makes it.
    const page = () => (
      <LocalDesign
        workspaceId={workspaceId}
        repositoryId="local-home"
        design="checkout"
        author={AUTHOR}
        account={null}
      />
    );
    const { rerender } = render(page());
    expect(await screen.findByText("board for checkout.design.yaml")).toBeInTheDocument();

    address.pathname = "/designs/local/local-home/renamed";
    rerender(page());
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(rememberOpen).toHaveBeenCalledTimes(1);
    expect(screen.getByText("board for checkout.design.yaml")).toBeInTheDocument();
  });
});
