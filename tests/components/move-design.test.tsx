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

import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { buildDesignFile } from "@/components/canvas/design-file";
import { type BoundRepository, useRepositoryBinding } from "@/components/canvas/design-provider";
import {
  type StoreChange,
  type StoreChangeOutcome,
  useChangeDesignStore,
} from "@/components/canvas/move-design";
import { initRepository, readFile, writeFile } from "@/workspace/storage/working-tree";
import { SHARED_WORKSPACE_ID, toAccountWorkspaceId } from "@/workspace/workspace";

import type { RepositoryHome } from "@/app/scenes";
import type { LocalStore } from "@/workspace/local-store";

const MINE: LocalStore = { workspaceId: toAccountWorkspaceId("4242"), addressSegment: "ada" };

const held: {
  changeStore: ((to: LocalStore, change: StoreChange) => Promise<StoreChangeOutcome>) | null;
  repository: BoundRepository | null;
} = { changeStore: null, repository: null };

function Probe() {
  const changeStore = useChangeDesignStore();
  const repository = useRepositoryBinding();
  useEffect(() => {
    held.changeStore = changeStore;
    held.repository = repository;
  });
  return null;
}

const mountSharedDesign = async (name: string) => {
  const design = { ...buildSeedDesign(() => crypto.randomUUID()), title: name };
  const workload = buildDefaultWorkload(design.nodes[0]?.id ?? "");
  const home: RepositoryHome = {
    repositoryId: `local-${name}`,
    workspaceId: SHARED_WORKSPACE_ID,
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
  window.history.replaceState(null, "", `/designs/local/public/${name}`);

  render(
    <CanvasProviders
      scene={{ name: "design", design: { id: name, design, workload, repository: home } }}
    >
      <Probe />
    </CanvasProviders>,
  );
  await waitFor(() => {
    expect(held.repository?.snapshot.state).toBe("uncommitted");
  });
  const changeStore = async (change: StoreChange) => {
    const changeDesignStore = held.changeStore;
    if (changeDesignStore === null) throw new Error("the board should be mounted");
    return await act(() => changeDesignStore(MINE, change));
  };
  const fileIn = (workspaceId: string) => readFile(workspaceId, home.repositoryId, home.designPath);
  return { changeStore, fileIn };
};

beforeEach(() => {
  held.changeStore = null;
  held.repository = null;
});

describe("a change of store for the design on the board", () => {
  it("moves the design to My local designs, with the board and no reload", async () => {
    const { changeStore, fileIn } = await mountSharedDesign("moved");

    const outcome = await changeStore("move");

    expect(outcome).toEqual({
      kind: "moved",
      address: "/designs/local/ada/moved",
      isSourceKept: false,
    });
    expect(window.location.pathname).toBe("/designs/local/ada/moved");
    expect(await fileIn(MINE.workspaceId)).toContain("title: moved");
    expect(await fileIn(SHARED_WORKSPACE_ID)).toBeUndefined();
    await waitFor(() => {
      expect(held.repository?.home.workspaceId).toBe(MINE.workspaceId);
    });
  });

  it("copies the design and leaves the board where it is", async () => {
    const { changeStore, fileIn } = await mountSharedDesign("copied");

    const outcome = await changeStore("copy");

    expect(outcome).toEqual({ kind: "copied", address: "/designs/local/ada/copied" });
    expect(window.location.pathname).toBe("/designs/local/public/copied");
    expect(await fileIn(MINE.workspaceId)).toContain("title: copied");
    expect(await fileIn(SHARED_WORKSPACE_ID)).toContain("title: copied");
    await waitFor(() => {
      expect(held.repository?.home.workspaceId).toBe(SHARED_WORKSPACE_ID);
    });
  });

  it("refuses a name that My local designs has, and the board stays", async () => {
    await initRepository(MINE.workspaceId, "local-other");
    await writeFile(MINE.workspaceId, "local-other", "taken.design.yaml", "title: taken\n");
    const { changeStore, fileIn } = await mountSharedDesign("taken");

    const outcome = await changeStore("move");

    expect(outcome).toMatchObject({ kind: "failed", error: { code: "name-taken" } });
    expect(window.location.pathname).toBe("/designs/local/public/taken");
    expect(await fileIn(SHARED_WORKSPACE_ID)).toContain("title: taken");
  });
});
