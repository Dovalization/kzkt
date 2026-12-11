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

// Next's router is one object for the life of the page. The shared stub in `setup-dom.ts` makes a
// new one on each call, and the binding effect would then bind again on every render.
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { writeDesignFile } from "@/components/canvas/design-file";
import {
  type BoundRepository,
  useDesignStore,
  useRepositoryBinding,
} from "@/components/canvas/design-provider";
import { initRepository, moveFile, readFile, writeFile } from "@/workspace/storage/working-tree";

import type { RepositoryHome } from "@/app/scenes";
import type { DesignStore } from "@/design/store";

const RENAMED_PATH = "renamed.design.yaml";

/** What the board's components would hold: the store and the bound repository. */
const held: { store: DesignStore | null; repository: BoundRepository | null } = {
  store: null,
  repository: null,
};

function Probe() {
  const store = useDesignStore();
  const repository = useRepositoryBinding();
  useEffect(() => {
    held.store = store;
    held.repository = repository;
  });
  return null;
}

const mountInRepository = async () => {
  const design = buildSeedDesign(() => crypto.randomUUID());
  const nodeId = design.nodes[0]?.id ?? "";
  const workload = buildDefaultWorkload(nodeId);
  const home: RepositoryHome = {
    repositoryId: "local-home",
    // A fresh workspace per test, so IndexedDB state cannot leak between them.
    workspaceId: (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-"),
    designPath: "checkout.design.yaml",
    author: { name: "Ada", email: "ada@example.com" },
  };
  await initRepository(home.workspaceId, home.repositoryId);
  await writeFile(
    home.workspaceId,
    home.repositoryId,
    home.designPath,
    writeDesignFile(design, workload),
  );

  render(
    <CanvasProviders
      scene={{ name: "design", design: { id: "local-home", design, workload, repository: home } }}
    >
      <Probe />
    </CanvasProviders>,
  );
  await waitFor(() => {
    expect(held.repository?.snapshot.state).toBe("uncommitted");
  });

  const store = held.store;
  const repository = held.repository;
  if (store === null || repository === null) throw new Error("the design should be bound");
  const fileAt = (path: string) => readFile(home.workspaceId, home.repositoryId, path);
  const scaleTo = (replicas: number) => {
    store.getState().dispatch({ op: "setReplicas", nodeId, replicas }, `scaled it to ${replicas}`);
  };
  const storeText = () => writeDesignFile(store.getState().design, store.getState().workload);

  return { store, repository, home, fileAt, scaleTo, storeText };
};

describe("a move of home", () => {
  beforeEach(() => {
    held.store = null;
    held.repository = null;
  });

  it("moves the design and keeps the store, with an edit made while the files moved", async () => {
    const { store, repository, fileAt, scaleTo, storeText } = await mountInRepository();
    scaleTo(4);

    const outcome = await act(() =>
      repository.moveHome("rename", async (from) => {
        const drained = storeText();
        scaleTo(6);
        await moveFile(from.workspaceId, from.repositoryId, {
          from: from.designPath,
          to: RENAMED_PATH,
          text: drained,
        });
        return { ...from, designPath: RENAMED_PATH };
      }),
    );

    expect(outcome).toMatchObject({ kind: "moved", home: { designPath: RENAMED_PATH } });
    expect(held.store).toBe(store);
    await waitFor(async () => {
      expect(await fileAt(RENAMED_PATH)).toContain("replicas: 6");
    });
    expect(await fileAt("checkout.design.yaml")).toBeUndefined();
    expect(held.repository?.home.designPath).toBe(RENAMED_PATH);
    expect(store.getState().hold).toBeNull();
  });

  it("writes to the new home after the change, and nothing to the old one", async () => {
    const { repository, fileAt, scaleTo, storeText } = await mountInRepository();

    await act(() =>
      repository.moveHome("rename", async (from) => {
        await moveFile(from.workspaceId, from.repositoryId, {
          from: from.designPath,
          to: RENAMED_PATH,
          text: storeText(),
        });
        return { ...from, designPath: RENAMED_PATH };
      }),
    );
    await waitFor(() => {
      expect(held.repository?.home.designPath).toBe(RENAMED_PATH);
    });
    scaleTo(9);

    await waitFor(async () => {
      expect(await fileAt(RENAMED_PATH)).toContain("replicas: 9");
    });
    expect(await fileAt("checkout.design.yaml")).toBeUndefined();
  });

  it("binds the old home again when the change throws, and keeps the edit made meanwhile", async () => {
    const { store, repository, fileAt, scaleTo } = await mountInRepository();

    const outcome = await act(() =>
      repository.moveHome("rename", () => {
        scaleTo(5);
        return Promise.reject(new Error("The disk is full."));
      }),
    );

    expect(outcome).toEqual({ kind: "failed", reason: "The disk is full." });
    await waitFor(async () => {
      expect(await fileAt("checkout.design.yaml")).toContain("replicas: 5");
    });
    expect(store.getState().hold).toBeNull();
  });

  it("refuses to start while another change holds the design", async () => {
    const { store, repository } = await mountInRepository();
    const moveFiles = vi.fn<(from: RepositoryHome) => Promise<RepositoryHome>>();
    store.getState().takeHold("move");

    const outcome = await act(() => repository.moveHome("rename", moveFiles));

    expect(outcome).toEqual({ kind: "held", holder: "move" });
    expect(moveFiles).not.toHaveBeenCalled();
    expect(store.getState().hold).toBe("move");
  });
});
