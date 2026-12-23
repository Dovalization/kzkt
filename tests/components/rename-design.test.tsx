import { useEffect } from "react";

import { act, render, waitFor } from "@testing-library/react";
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

const failingMove = vi.hoisted(() => ({ isFailing: false }));
const heldReads = vi.hoisted(() => ({
  until: undefined as Promise<void> | undefined,
  release: () => {},
}));
vi.mock("@/workspace/storage/workspace", async (importActual) => {
  const actual = await importActual<typeof Workspace>();
  return {
    ...actual,
    // The rename's last step before it sets the title, so a read held until here lands after it.
    findDesignRepository: async (...args: Parameters<typeof actual.findDesignRepository>) => {
      const found = await actual.findDesignRepository(...args);
      heldReads.release();
      return found;
    },
  };
});
vi.mock("@/workspace/storage/working-tree", async (importActual) => {
  const actual = await importActual<typeof WorkingTree>();
  return {
    ...actual,
    moveFile: async (...args: Parameters<typeof actual.moveFile>) => {
      if (failingMove.isFailing) throw new Error("The disk is full.");
      await actual.moveFile(...args);
    },
    readFile: async (...args: Parameters<typeof actual.readFile>) => {
      const [, , path] = args;
      if (path === "checkout.design.yaml") await heldReads.until;
      return await actual.readFile(...args);
    },
  };
});

import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { buildDesignFile } from "@/components/canvas/design-file";
import { useDesign } from "@/components/canvas/design-provider";
import { type RenameResult, useRenameDesign } from "@/components/canvas/rename-design";
import { readRecentDesigns, writeRecentDesign } from "@/workspace/storage/recent";
import { initRepository, readFile, writeFile } from "@/workspace/storage/working-tree";

import type { RepositoryHome } from "@/app/scenes";
import type * as WorkingTree from "@/workspace/storage/working-tree";
import type * as Workspace from "@/workspace/storage/workspace";

const ADDRESS = "/designs/local/ada/checkout";

const held: { rename: ((title: string) => Promise<RenameResult>) | null; title?: string } = {
  rename: null,
};

function Probe() {
  const rename = useRenameDesign();
  const title = useDesign((state) => state.design.title);
  useEffect(() => {
    held.rename = rename;
    held.title = title;
  });
  return null;
}

const mountDesign = async (overrides: Partial<RepositoryHome> = {}) => {
  const design = { ...buildSeedDesign(() => crypto.randomUUID()), title: "Checkout" };
  const workload = buildDefaultWorkload(design.nodes[0]?.id ?? "");
  const home: RepositoryHome = {
    repositoryId: "local-home",
    workspaceId: (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-"),
    designPath: "checkout.design.yaml",
    author: { name: "Ada", email: "ada@example.com" },
    ...overrides,
  };
  await initRepository(home.workspaceId, home.repositoryId);
  await writeFile(
    home.workspaceId,
    home.repositoryId,
    home.designPath,
    buildDesignFile(design, workload),
  );

  const scene = {
    name: "design" as const,
    design: { id: "local-home", design, workload, repository: home },
  };
  render(
    <CanvasProviders scene={scene}>
      <Probe />
    </CanvasProviders>,
  );
  await waitFor(() => {
    expect(held.rename).not.toBeNull();
  });
  const fileAt = (path: string) => readFile(home.workspaceId, home.repositoryId, path);
  const rename = async (title: string) => {
    const renameDesign = held.rename;
    if (renameDesign === null) throw new Error("the board should be mounted");
    return await act(() => renameDesign(title));
  };
  return { home, fileAt, rename };
};

beforeEach(() => {
  held.rename = null;
  failingMove.isFailing = false;
  heldReads.until = undefined;
  heldReads.release = () => {};
  window.history.replaceState(null, "", `${ADDRESS}?branch=main`);
});

describe("the rename of a design in this browser", () => {
  it("moves the title, the file and the address together, and the opens follow", async () => {
    const { home, fileAt, rename } = await mountDesign();
    writeRecentDesign(home.workspaceId, home.repositoryId, "checkout", 1);

    const outcome = await rename("Payments Flow");

    expect(outcome).toEqual({ kind: "renamed", address: "/designs/local/ada/payments-flow" });
    expect(window.location.pathname).toBe("/designs/local/ada/payments-flow");
    expect(window.location.search).toBe("?branch=main");
    await waitFor(async () => {
      expect(await fileAt("payments-flow.design.yaml")).toContain("title: Payments Flow");
    });
    expect(await fileAt("checkout.design.yaml")).toBeUndefined();
    expect(readRecentDesigns(home.workspaceId, 5).map((open) => open.design)).toEqual([
      "payments-flow",
    ]);
  });

  it("keeps the new title when the rename comes before the design has finished opening", async () => {
    heldReads.until = new Promise((resolve) => {
      heldReads.release = resolve;
    });
    const { fileAt, rename } = await mountDesign();

    expect(await rename("Payments Flow")).toEqual({
      kind: "renamed",
      address: "/designs/local/ada/payments-flow",
    });
    expect(await fileAt("payments-flow.design.yaml")).toContain("title: Payments Flow");
  });

  it("refuses a name that another design in the same store has, and changes nothing", async () => {
    const { home, fileAt, rename } = await mountDesign();
    await initRepository(home.workspaceId, "local-other");
    await writeFile(home.workspaceId, "local-other", "payments.design.yaml", "title: Payments\n");

    const outcome = await rename("Payments");

    expect(outcome.kind).toBe("title-taken");
    expect(window.location.pathname).toBe(ADDRESS);
    expect(await fileAt("checkout.design.yaml")).toContain("title: Checkout");
  });

  it("puts the title back when the files cannot move", async () => {
    const { fileAt, rename } = await mountDesign();
    failingMove.isFailing = true;

    const outcome = await rename("Payments");

    expect(outcome).toMatchObject({ kind: "failed", error: { response: "The disk is full." } });
    expect(window.location.pathname).toBe(ADDRESS);
    // The board too: the file alone never held the new title.
    expect(held.title).toBe("Checkout");
    await waitFor(async () => {
      expect(await fileAt("checkout.design.yaml")).toContain("title: Checkout");
    });
  });

  it("changes only the title of a design with a remote", async () => {
    const remote = {
      gitProvider: "github",
      host: "github.com",
      projectPath: "ada/designs",
      branch: "main",
      headSha: "a".repeat(40),
    };
    const { fileAt, rename } = await mountDesign({ remote } as Partial<RepositoryHome>);

    expect(await rename("Payments")).toEqual({ kind: "retitled" });
    expect(window.location.pathname).toBe(ADDRESS);
    expect(await fileAt("payments.design.yaml")).toBeUndefined();
  });
});
