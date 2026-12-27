import "fake-indexeddb/auto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { markWritePending } from "@/shared/infra/unload-warning";
import {
  buildLocalRepositoryId,
  toOldRepositoryId,
  toRepositoryId,
  toWorkspacePath,
} from "@/workspace/repository";
import { runInCloneTurn } from "@/workspace/storage/clone-turn";
import { createDesignTurn, toDesignLockName } from "@/workspace/storage/design-turn";
import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit } from "@/workspace/storage/history";
import { writeOrigin } from "@/workspace/storage/remote";
import { runInRepositoryTurn } from "@/workspace/storage/repository-turn";
import { initRepository, readFile, writeFile } from "@/workspace/storage/working-tree";
import {
  isRepository,
  readRepositories,
  removeClosedRepository,
  removeRepository,
} from "@/workspace/storage/workspace";

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const ORIGIN = { gitProvider: "github", host: "github.com", projectPath: "acme/platform" };
const DESIGN = "systems/checkout.design.yaml";
const LOCAL_ID = buildLocalRepositoryId("a");

const settle = (forMs = 30) => new Promise((resolve) => setTimeout(resolve, forMs));

const seed = async (id: string, designPath = DESIGN) => {
  const workspaceId = `forget-${crypto.randomUUID()}`;
  await initRepository(workspaceId, id);
  await writeFile(workspaceId, id, designPath, "title: Checkout\n");
  await commit(workspaceId, id, "Add it", AUTHOR);
  return workspaceId;
};

/** A tab that has the design open, until `close`. */
const openInTab = async (name: string) => {
  const turn = createDesignTurn();
  await turn.take(name, { signal: new AbortController().signal, onWaiting: () => undefined });
  return {
    close: async () => {
      turn.release();
      await settle();
    },
  };
};

beforeEach(() => {
  vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the removal of a repository", () => {
  it.each([
    { step: "a step of git", runInTurn: runInRepositoryTurn },
    { step: "a clone", runInTurn: runInCloneTurn },
  ])("waits for $step of another tab", async ({ runInTurn }) => {
    const workspaceId = await seed(LOCAL_ID);
    const otherTab = { finish: () => {} };
    const theirStep = runInTurn(
      workspaceId,
      LOCAL_ID,
      () =>
        new Promise<void>((resolve) => {
          otherTab.finish = resolve;
        }),
    );

    const removal = removeRepository(workspaceId, LOCAL_ID);
    await settle();
    expect(await readFile(workspaceId, LOCAL_ID, DESIGN)).toBe("title: Checkout\n");

    otherTab.finish();
    await theirStep;
    expect(await removal).toBe(true);
    expect(await isRepository(workspaceId, LOCAL_ID)).toBe(false);
  });

  it("leaves nothing for a commit that waited for it", async () => {
    const workspaceId = await seed(LOCAL_ID);
    await writeFile(workspaceId, LOCAL_ID, DESIGN, "title: Changed\n");

    const removal = removeRepository(workspaceId, LOCAL_ID);
    const waiting = commit(workspaceId, LOCAL_ID, "Too late", AUTHOR).catch(() => undefined);

    expect(await removal).toBe(true);
    expect(await waiting).toBeUndefined();
    const names = await getWorkspaceFilesystem(workspaceId).promises.readdir("/");
    expect(names).toEqual([]);
  });
});

describe("a repository that somebody removes", () => {
  it("stays while a tab has its design open, and goes when that tab has closed it", async () => {
    const workspaceId = await seed(LOCAL_ID);
    const tab = await openInTab(toDesignLockName({ workspaceId, designPath: DESIGN }));

    await expect(removeClosedRepository(workspaceId, LOCAL_ID)).rejects.toMatchObject({
      code: "open-in-another-tab",
      facts: { designName: "systems/checkout" },
    });
    expect(await isRepository(workspaceId, LOCAL_ID)).toBe(true);

    await tab.close();
    await removeClosedRepository(workspaceId, LOCAL_ID);
    expect(await isRepository(workspaceId, LOCAL_ID)).toBe(false);
  });

  it("is found open by its address, also in an older folder", async () => {
    const id = toOldRepositoryId(ORIGIN);
    const workspaceId = await seed(id);
    await writeOrigin(workspaceId, id, ORIGIN);
    // A design that this branch does not have can be open too.
    const place = {
      workspaceId,
      repositoryId: toRepositoryId(ORIGIN),
      designPath: "new.design.yaml",
    };
    const tab = await openInTab(toDesignLockName(place));

    await expect(removeClosedRepository(workspaceId, id)).rejects.toMatchObject({
      facts: { designName: "new" },
    });
    await tab.close();
  });

  it("goes while a design of another repository is open", async () => {
    const workspaceId = await seed(LOCAL_ID);
    const other = { workspaceId, designPath: "orders.design.yaml" };
    const tab = await openInTab(toDesignLockName(other));

    await removeClosedRepository(workspaceId, LOCAL_ID);
    expect(await isRepository(workspaceId, LOCAL_ID)).toBe(false);
    await tab.close();
  });

  it("goes after the last edit of a page that this tab has just left", async () => {
    const workspaceId = await seed(LOCAL_ID);
    const tab = await openInTab(toDesignLockName({ workspaceId, designPath: DESIGN }));
    const markLanded = markWritePending();
    const closing = tab.close();

    const removal = removeClosedRepository(workspaceId, LOCAL_ID);
    await settle();
    expect(await isRepository(workspaceId, LOCAL_ID)).toBe(true);
    markLanded();
    await Promise.all([closing, removal]);
    expect(await isRepository(workspaceId, LOCAL_ID)).toBe(false);
  });

  it.each([
    { state: "opens", isLeft: false, code: "open-in-another-tab" },
    { state: "opens, and is left with an edit to write,", isLeft: true, code: "still-saving" },
  ])("stays when its design $state while the removal waits", async ({ isLeft, code }) => {
    const workspaceId = await seed(LOCAL_ID);
    const step = { finish: () => {} };
    const theirStep = runInRepositoryTurn(
      workspaceId,
      LOCAL_ID,
      () =>
        new Promise<void>((resolve) => {
          step.finish = resolve;
        }),
    );
    const removal = removeClosedRepository(workspaceId, LOCAL_ID).catch((error: unknown) => error);
    await settle();

    const tab = await openInTab(toDesignLockName({ workspaceId, designPath: DESIGN }));
    const markLanded = isLeft ? markWritePending() : () => undefined;
    const closing = isLeft ? tab.close() : undefined;
    step.finish();
    await theirStep;

    // The last edit waits for the turn that the removal has, so the removal must not wait for it.
    const answer = await Promise.race([removal, settle(2000)]);
    expect(answer).toMatchObject({ code, facts: { designName: "systems/checkout" } });
    expect(await isRepository(workspaceId, LOCAL_ID)).toBe(true);
    markLanded();
    await (closing ?? tab.close());
  });

  it("stays when the last edit of a page that this tab has left never lands", async () => {
    const workspaceId = await seed(LOCAL_ID);
    const tab = await openInTab(toDesignLockName({ workspaceId, designPath: DESIGN }));
    const markLanded = markWritePending();
    const closing = tab.close();
    await settle();

    const setActualTimeout = globalThis.setTimeout;
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((work: () => void, delayMs?: number) =>
      setActualTimeout(work, delayMs === 10_000 ? 20 : delayMs)) as typeof setTimeout);
    await expect(removeClosedRepository(workspaceId, LOCAL_ID)).rejects.toMatchObject({
      code: "still-saving",
      facts: { designName: "systems/checkout" },
    });
    expect(await isRepository(workspaceId, LOCAL_ID)).toBe(true);
    markLanded();
    await closing;
  });

  it("goes where its settings cannot be read", async () => {
    const id = toRepositoryId(ORIGIN);
    const workspaceId = await seed(id);
    const disk = getWorkspaceFilesystem(workspaceId).promises;
    const config = toWorkspacePath(id, ".git/config");
    const readActual = disk.readFile.bind(disk);
    const reading = vi.spyOn(disk, "readFile").mockImplementation((async (
      ...args: Parameters<typeof readActual>
    ) => {
      if (args[0] === config) throw new Error("This file cannot be read.");
      return await readActual(...args);
    }) as typeof readActual);

    await removeClosedRepository(workspaceId, id);
    reading.mockRestore();
    expect(await isRepository(workspaceId, id)).toBe(false);
  });
});

describe("the folder that a push leaves when it ends after the removal", () => {
  it("is not a repository, and the list still has the others", async () => {
    const workspaceId = await seed(LOCAL_ID);
    const disk = getWorkspaceFilesystem(workspaceId).promises;
    await disk.mkdir("/left-over");
    await disk.mkdir("/left-over/.git");
    await disk.mkdir("/left-over/.git/refs");

    const found = await readRepositories(workspaceId);
    expect(found.map(({ repository }) => repository.id)).toEqual([LOCAL_ID]);
  });
});
