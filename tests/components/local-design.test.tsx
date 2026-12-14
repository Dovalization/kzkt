import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const address = { pathname: "/designs/local/ada/checkout" };
const router = { replace: vi.fn(), refresh: () => {}, push: () => {} };

// Next keeps the hooks in step with `history.replaceState`; here a test moves the address itself.
vi.mock("next/navigation", () => ({
  usePathname: () => address.pathname,
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/canvas/canvas", () => ({
  Canvas: ({ scene }: { scene: { design: { repository: { designPath: string } } } }) => (
    <p>board for {scene.design.repository.designPath}</p>
  ),
}));

vi.mock("@/components/designs/save-as-file", () => ({ saveAsFile: vi.fn() }));

const writeRecentDesign = vi.fn();
vi.mock("@/workspace/storage/recent", () => ({
  writeRecentDesign: (...args: unknown[]) => writeRecentDesign(...args),
}));

import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import { buildDesignFile } from "@/components/canvas/design-file";
import { saveAsFile } from "@/components/designs/save-as-file";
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
      buildDesignFile(design, buildDefaultWorkload(design.nodes[0]?.id ?? "")),
    );
    await commit(workspaceId, "local-home", "Add checkout", AUTHOR);

    // A new element each time, so the second render is a real one, as a change of route makes it.
    const page = () => (
      <LocalDesign
        workspaceId={workspaceId}
        design="checkout"
        author={AUTHOR}
        account={null}
        accountStore={undefined}
      />
    );
    const { rerender } = render(page());
    expect(await screen.findByText("board for checkout.design.yaml")).toBeInTheDocument();

    address.pathname = "/designs/local/ada/renamed";
    rerender(page());
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(writeRecentDesign).toHaveBeenCalledTimes(1);
    expect(screen.getByText("board for checkout.design.yaml")).toBeInTheDocument();
  });
  it("finds the repository that holds the design by its name", async () => {
    const workspaceId = "local-design-by-name";
    const design = buildSeedDesign(() => crypto.randomUUID());
    const text = buildDesignFile(design, buildDefaultWorkload(design.nodes[0]?.id ?? ""));
    for (const [repositoryId, path] of [
      ["local-first", "orders.design.yaml"],
      ["local-second", "checkout.design.yaml"],
    ] as const) {
      await initRepository(workspaceId, repositoryId);
      await writeFile(workspaceId, repositoryId, path, text);
      await commit(workspaceId, repositoryId, `Add ${path}`, AUTHOR);
    }

    render(
      <LocalDesign
        workspaceId={workspaceId}
        design="checkout"
        author={AUTHOR}
        account={null}
        accountStore={undefined}
      />,
    );

    expect(await screen.findByText("board for checkout.design.yaml")).toBeInTheDocument();
    expect(writeRecentDesign).toHaveBeenLastCalledWith(
      workspaceId,
      "local-second",
      "checkout",
      expect.any(Number),
    );
  });

  it("says so when no repository in the store holds the name", async () => {
    render(
      <LocalDesign
        accountStore={undefined}
        workspaceId="local-design-none"
        design="checkout"
        author={AUTHOR}
        account={null}
      />,
    );

    expect(await screen.findByText("This browser has no design called checkout.")).toBeVisible();
  });

  it("gives that page a main landmark and a heading for its sentence", async () => {
    render(
      <LocalDesign
        accountStore={undefined}
        workspaceId="local-design-none-landmark"
        design="checkout"
        author={AUTHOR}
        account={null}
      />,
    );

    const heading = await screen.findByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("This browser has no design called checkout.");
    expect(screen.getByRole("main")).toContainElement(heading);
  });

  it("says why a file does not parse, and offers its bytes, rather than calling it missing", async () => {
    const workspaceId = "local-design-unreadable";
    const unreadableText = "schema: sdc/design@1\n";
    await initRepository(workspaceId, "local-home");
    await writeFile(workspaceId, "local-home", "checkout.design.yaml", unreadableText);
    await commit(workspaceId, "local-home", "Add checkout", AUTHOR);

    render(
      <LocalDesign
        workspaceId={workspaceId}
        design="checkout"
        author={AUTHOR}
        account={null}
        accountStore={undefined}
      />,
    );

    expect(await screen.findByText("checkout could not be read.")).toBeVisible();
    expect(screen.getByText(/from before kzkt\/design@1/)).toBeVisible();
    expect(screen.queryByText("This browser has no design called checkout.")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Download the file" }));
    expect(saveAsFile).toHaveBeenCalledWith(unreadableText, "checkout.design.yaml");
  });
});
