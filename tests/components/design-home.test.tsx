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
import { buildDesignFile } from "@/components/canvas/design-file";
import {
  type BoundRepository,
  useDesignStore,
  useRepositoryBinding,
} from "@/components/canvas/design-provider";
import { DesignTurnProvider } from "@/components/canvas/design-turn-context";
import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { initRepository, moveFile, readFile, writeFile } from "@/workspace/storage/working-tree";

import type { RepositoryHome } from "@/app/scenes";
import type { DesignStore } from "@/design/store";
import type { DesignTurn } from "@/workspace/storage/design-turn";

const RENAMED_PATH = "renamed.design.yaml";
const toRenamed = (from: RepositoryHome): RepositoryHome => ({ ...from, designPath: RENAMED_PATH });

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

const FREE: DesignTurn = {
  take: () => Promise.resolve(true),
  takeNext: () => Promise.resolve({ keep: () => undefined, release: () => undefined }),
  keepUntil: () => undefined,
  release: () => undefined,
};

const mountInRepository = async (turn = FREE) => {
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
    buildDesignFile(design, workload),
  );

  const scene = {
    name: "design" as const,
    design: { id: "local-home", design, workload, repository: home },
  };
  const page = (shown: typeof scene) => (
    <DesignTurnProvider turn={turn}>
      <CanvasProviders scene={shown}>
        <Probe />
      </CanvasProviders>
    </DesignTurnProvider>
  );
  const { rerender } = render(page(scene));
  // A refresh hands the page a new scene, which seeds the home again and binds it.
  const bindAgainAt = (designPath: string) => {
    const refreshed = {
      ...scene,
      design: { ...scene.design, repository: { ...home, designPath } },
    };
    rerender(page(refreshed));
  };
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
  const storeText = () => buildDesignFile(store.getState().design, store.getState().workload);

  const renameTo = (path: string) => ({
    findTarget: (from: RepositoryHome) => ({ ...from, designPath: path }),
    moveFiles: async (from: RepositoryHome) => {
      await moveFile(from.workspaceId, from.repositoryId, {
        from: from.designPath,
        to: path,
        text: storeText(),
      });
    },
  });

  return { store, repository, home, fileAt, scaleTo, storeText, renameTo, bindAgainAt };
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
      repository.moveToStore("rename", {
        findTarget: toRenamed,
        moveFiles: async (from) => {
          const drained = storeText();
          scaleTo(6);
          await moveFile(from.workspaceId, from.repositoryId, {
            from: from.designPath,
            to: RENAMED_PATH,
            text: drained,
          });
        },
      }),
    );

    expect(outcome).toMatchObject({ kind: "moved", home: { designPath: RENAMED_PATH } });
    expect(held.store).toBe(store);
    await waitFor(async () => {
      expect(await fileAt(RENAMED_PATH)).toContain("replicas: 6");
    });
    expect(await fileAt("checkout.design.yaml")).toBeUndefined();
    expect(held.repository?.home.designPath).toBe(RENAMED_PATH);
    await waitFor(() => {
      expect(store.getState().hold).toBeNull();
    });
  });

  it("writes to the new home after the change, and nothing to the old one", async () => {
    const { repository, fileAt, scaleTo, storeText } = await mountInRepository();

    await act(() =>
      repository.moveToStore("rename", {
        findTarget: toRenamed,
        moveFiles: async (from) => {
          await moveFile(from.workspaceId, from.repositoryId, {
            from: from.designPath,
            to: RENAMED_PATH,
            text: storeText(),
          });
        },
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
      repository.moveToStore("rename", {
        findTarget: toRenamed,
        moveFiles: () => {
          scaleTo(5);
          return Promise.reject(new Error("The disk is full."));
        },
      }),
    );

    expect(outcome).toMatchObject({ kind: "failed", error: { response: "The disk is full." } });
    await waitFor(async () => {
      expect(await fileAt("checkout.design.yaml")).toContain("replicas: 5");
    });
    await waitFor(() => {
      expect(store.getState().hold).toBeNull();
    });
  });

  it("refuses to start while another change holds the design", async () => {
    const { store, repository } = await mountInRepository();
    const moveFiles = vi.fn<(from: RepositoryHome) => Promise<void>>();
    store.getState().takeHold("move");

    const outcome = await act(() =>
      repository.moveToStore("rename", { findTarget: toRenamed, moveFiles }),
    );

    expect(outcome).toEqual({ kind: "held", holder: "move" });
    expect(moveFiles).not.toHaveBeenCalled();
    expect(store.getState().hold).toBe("move");
  });

  it("holds the design until the new home has bound, so a second move in that gap is refused", async () => {
    const { repository, renameTo } = await mountInRepository();
    const secondMove = vi.fn<(from: RepositoryHome) => Promise<void>>();

    // Outside `act`, so the effect that binds the new home has not run when the second move starts.
    const first = await repository.moveToStore("rename", renameTo(RENAMED_PATH));
    const second = await repository.moveToStore("rename", {
      findTarget: toRenamed,
      moveFiles: secondMove,
    });

    expect(first).toMatchObject({ kind: "moved" });
    expect(second).toEqual({ kind: "held", holder: "rename" });
    expect(secondMove).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(held.store?.getState().hold).toBeNull();
    });
  });

  it("does not move the files where another tab has a design of the new name", async () => {
    const taken: DesignTurn = {
      take: () => Promise.resolve(true),
      takeNext: () => Promise.resolve("taken"),
      keepUntil: () => undefined,
      release: () => undefined,
    };
    const { store, repository, fileAt, scaleTo } = await mountInRepository(taken);
    const moveFiles = vi.fn<(from: RepositoryHome) => Promise<void>>();

    const outcome = await act(() =>
      repository.moveToStore("rename", { findTarget: toRenamed, moveFiles }),
    );

    expect(outcome).toMatchObject({
      kind: "failed",
      error: {
        code: "open-in-another-tab",
        reason: "A design called renamed is open in another tab.",
      },
    });
    expect(moveFiles).not.toHaveBeenCalled();
    expect(store.getState().hold).toBeNull();
    scaleTo(8);
    await waitFor(async () => {
      expect(await fileAt("checkout.design.yaml")).toContain("replicas: 8");
    });
  });

  it("lets the store win at the first bind after a move only, and the disk at a later one", async () => {
    const { store, repository, fileAt, home, scaleTo, renameTo, bindAgainAt } =
      await mountInRepository();
    await act(() => repository.moveToStore("rename", renameTo(RENAMED_PATH)));
    scaleTo(2);
    await waitFor(async () => {
      expect(await fileAt(RENAMED_PATH)).toContain("replicas: 2");
    });

    // Another tab changes the file, and a refresh then binds the renamed path again.
    const changedElsewhere = (await fileAt(RENAMED_PATH))?.replace("replicas: 2", "replicas: 7");
    await writeFile(home.workspaceId, home.repositoryId, RENAMED_PATH, changedElsewhere ?? "");
    bindAgainAt(RENAMED_PATH);

    await waitFor(() => {
      expect(store.getState().design.nodes[0]?.replicas).toBe(7);
    });
    expect(await fileAt(RENAMED_PATH)).toContain("replicas: 7");
  });

  it("keeps an edit whose write still waits when the same design is bound again", async () => {
    const { store, fileAt, scaleTo, bindAgainAt } = await mountInRepository();

    // The first write has begun with its text when the second edit comes, and then the page is new.
    scaleTo(12);
    await new Promise((resolve) => setTimeout(resolve, 0));
    scaleTo(120);
    bindAgainAt("checkout.design.yaml");

    await waitFor(async () => {
      expect(await fileAt("checkout.design.yaml")).toContain("replicas: 120");
    });
    expect(store.getState().design.nodes[0]?.replicas).toBe(120);
  });

  it("keeps the last key press in a field while the same design is bound again", async () => {
    const { store, fileAt, home, bindAgainAt } = await mountInRepository();
    const nodeId = store.getState().design.nodes[0]?.id ?? "";
    const typeReplicas = (replicas: number) => {
      const command = { op: "setReplicas", nodeId, replicas } as const;
      store.getState().dispatch(command, "scaled it", { coalesceKey: "replicas" });
    };
    typeReplicas(12);
    await waitFor(async () => {
      expect(await fileAt(home.designPath)).toContain("replicas: 12");
    });

    bindAgainAt(home.designPath);
    typeReplicas(120);

    await waitFor(async () => {
      expect(await fileAt(home.designPath)).toContain("replicas: 120");
    });
    expect(store.getState().design.nodes[0]?.replicas).toBe(120);
  });

  it("keeps an edit whose write failed when the same design is bound again", async () => {
    const { store, fileAt, home, scaleTo, bindAgainAt } = await mountInRepository();
    const disk = getWorkspaceFilesystem(home.workspaceId).promises;
    const refusing = vi.spyOn(disk, "writeFile").mockRejectedValue(new Error("no space"));
    scaleTo(120);
    await waitFor(() => {
      expect(refusing).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(held.repository?.snapshot.failure).toBeDefined();
    });
    refusing.mockRestore();

    bindAgainAt(home.designPath);

    await waitFor(async () => {
      expect(await fileAt(home.designPath)).toContain("replicas: 120");
    });
    expect(store.getState().design.nodes[0]?.replicas).toBe(120);
  });

  it("clears the hold when the bind after a move fails", async () => {
    const { store, repository, home } = await mountInRepository();
    const disk = getWorkspaceFilesystem(home.workspaceId).promises;
    const refusal = vi.spyOn(disk, "writeFile").mockRejectedValue(new Error("The disk is full."));

    // A home with no file yet, so the bind has to write the store's text there, and cannot.
    const outcome = await act(() =>
      repository.moveToStore("rename", {
        findTarget: toRenamed,
        moveFiles: () => Promise.resolve(),
      }),
    );

    expect(outcome).toMatchObject({ kind: "moved" });
    await waitFor(() => {
      expect(held.repository?.snapshot.failure).toMatchObject({
        step: "save",
        error: { response: "The disk is full." },
      });
    });
    expect(store.getState().hold).toBeNull();
    refusal.mockRestore();
  });
});
