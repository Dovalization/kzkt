import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const router = {
  push: () => {},
  replace: () => {},
  refresh: () => {},
  back: () => {},
  forward: () => {},
  prefetch: () => {},
};

// One router for the life of the page, as in `design-home.test.tsx`.
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { buildDesignFile } from "@/components/canvas/design-file";
import { DesignLocationProvider } from "@/components/canvas/design-location";
import { TitleAndLocationDialog } from "@/components/canvas/title-and-location-dialog";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";
import { SHARED_WORKSPACE_ID, toAccountWorkspaceId } from "@/workspace/workspace";

import type { RepositoryHome } from "@/app/scenes";
import type { LocalStore } from "@/workspace/local-store";

const MINE: LocalStore = { workspaceId: toAccountWorkspaceId("5151"), addressSegment: "ada" };

const openDialog = async (
  name: string,
  { workspaceId, accountStore }: { workspaceId: string; accountStore: LocalStore | undefined },
) => {
  const design = { ...buildSeedDesign(() => crypto.randomUUID()), title: name };
  const workload = buildDefaultWorkload(design.nodes[0]?.id ?? "");
  const home: RepositoryHome = {
    repositoryId: `local-${name}`,
    workspaceId,
    designPath: `${name}.design.yaml`,
    author: { name: "Ada", email: "ada@example.com" },
  };
  await initRepository(home.workspaceId, home.repositoryId);
  await writeFile(
    home.workspaceId,
    home.repositoryId,
    home.designPath,
    buildDesignFile(design, workload),
  );
  const onOpenChange = vi.fn();
  render(
    <DesignLocationProvider accountStore={accountStore}>
      <CanvasProviders
        scene={{ name: "design", design: { id: name, design, workload, repository: home } }}
        readOnly={false}
      >
        <TitleAndLocationDialog title={name} isOpen onOpenChange={onOpenChange} />
      </CanvasProviders>
    </DesignLocationProvider>,
  );
  await screen.findByRole("dialog", { name: "Title and location" });
  return { onOpenChange };
};

beforeEach(() => {
  window.history.replaceState(null, "", "/designs/local/public/x");
});

describe("the title and location dialog", () => {
  it("tells a visitor where the design is kept, with a sign-in link and no choice", async () => {
    await openDialog("visited", { workspaceId: SHARED_WORKSPACE_ID, accountStore: undefined });

    expect(screen.getByText(/Kept in this browser/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/sign-in?callbackUrl=%2Fdesigns%2Flocal%2Fpublic%2Fx",
    );
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getByText("Address: /designs/local/public/visited")).toBeVisible();
  });

  it("offers no move out of My local designs", async () => {
    await openDialog("mine", { workspaceId: MINE.workspaceId, accountStore: MINE });

    expect(screen.getByText(/Kept in: My local designs/)).toBeVisible();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("button", { name: "Move" })).toBeNull();
  });

  it("offers a move or a copy of a shared design to My local designs, and shows the new address", async () => {
    await openDialog("shared", { workspaceId: SHARED_WORKSPACE_ID, accountStore: MINE });
    expect(screen.getByRole("button", { name: "Save" })).toBeVisible();

    await userEvent.click(screen.getByRole("radio", { name: "My local designs" }));
    await userEvent.clear(screen.getByRole("textbox", { name: "Title" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Title" }), "Payments Flow");

    expect(screen.getByRole("button", { name: "Move" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Save a copy" })).toBeVisible();
    expect(screen.getByText("Address: /designs/local/ada/payments-flow")).toBeVisible();
  });

  it("changes nothing on Keep", async () => {
    const { onOpenChange } = await openDialog("kept", {
      workspaceId: SHARED_WORKSPACE_ID,
      accountStore: undefined,
    });
    await userEvent.type(screen.getByRole("textbox", { name: "Title" }), " more");

    await userEvent.click(screen.getByRole("button", { name: "Keep as is" }));

    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false, expect.anything());
    });
    expect(window.location.pathname).toBe("/designs/local/public/x");
  });
});
