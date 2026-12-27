import "fake-indexeddb/auto";

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { Repository } from "@/workspace/repository";
import type * as RemoteModule from "@/workspace/storage/remote";

/** What the Git provider holds, which a test changes before the app fetches. */
const provider = vi.hoisted(() => ({ nextMainConfig: undefined as string | undefined }));

// One object, as Next gives: a new one on each call would bind the repository again at each render.
const router = vi.hoisted(() => ({ replace: () => {}, refresh: () => {}, push: () => {} }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/designs/github.com/acme/infra/-/shop",
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(),
}));

// The board needs a GPU. The Issues panel, and the two steps of git that a test takes, stand for it.
vi.mock("@/components/canvas/canvas", async () => {
  const { CanvasProviders } = await import("@/components/canvas/canvas-providers");
  const { BottomPanel, BottomPanelProvider } = await import("@/components/canvas/bottom-panel");
  const { useRepositoryBinding } = await import("@/components/canvas/design-provider");

  function Steps() {
    const repository = useRepositoryBinding();
    return (
      <>
        <button type="button" onClick={() => void repository?.sync()}>
          Sync
        </button>
        <button type="button" onClick={() => void repository?.switchTo("experiment")}>
          Go to experiment
        </button>
        <button type="button" onClick={() => void repository?.switchTo("main")}>
          Go to main
        </button>
      </>
    );
  }

  return {
    Canvas: ({ scene }: { scene: Parameters<typeof CanvasProviders>[0]["scene"] }) => (
      <CanvasProviders scene={scene}>
        <Steps />
        <BottomPanelProvider>
          <BottomPanel />
        </BottomPanelProvider>
      </CanvasProviders>
    ),
  };
});

vi.mock("@/workspace/storage/recent", () => ({
  rememberOpen: vi.fn(),
  writeRecentDesign: vi.fn(),
}));

const DESIGN_PATH = "shop.design.yaml";
const SWITCHED_OFF = "ignore:\n  - call.without-timeout\n";
const NOTHING_OFF = "ignore: []\n";
const TITLE = "Call with no timeout";

/** A commit on the Git provider with the design and this config, on the branch that the ref names. */
const writeOnProvider = async (
  workspaceId: string,
  id: string,
  branch: string,
  config: string,
): Promise<void> => {
  const { resolveRef, writeBlob, writeCommit, writeRef, writeTree } =
    await import("isomorphic-git");
  const { getWorkspaceFilesystem } = await import("@/workspace/storage/filesystem");
  const at = { fs: getWorkspaceFilesystem(workspaceId), dir: `/${id}` };

  const parent = await resolveRef({ ...at, ref: "refs/remotes/origin/main" });
  const entries = await Promise.all(
    [
      { path: "kzkt.config.yaml", text: config },
      { path: DESIGN_PATH, text: design.text },
    ].map(async ({ path, text }) => ({
      mode: "100644",
      path,
      type: "blob" as const,
      oid: await writeBlob({ ...at, blob: new TextEncoder().encode(text) }),
    })),
  );
  const tree = await writeTree({ ...at, tree: entries });
  const who = { name: "Someone", email: "else@example.com", timestamp: 1, timezoneOffset: 0 };
  const oid = await writeCommit({
    ...at,
    commit: { tree, parent: [parent], author: who, committer: who, message: "their work" },
  });
  await writeRef({ ...at, ref: `refs/remotes/origin/${branch}`, value: oid, force: true });
};

const design = vi.hoisted(() => ({ text: "", workspaceId: "", repositoryId: "" }));

// Only the wire is stubbed. A clone leaves a commit, and a branch that somebody else pushed.
vi.mock("@/workspace/storage/remote", async (importActual) => ({
  ...(await importActual<typeof RemoteModule>()),
  cloneRepository: async (workspaceId: string, id: string, origin: unknown, branch: string) => {
    const { writeRef } = await import("isomorphic-git");
    const { getWorkspaceFilesystem } = await import("@/workspace/storage/filesystem");
    const { commit } = await import("@/workspace/storage/history");
    const { initRepository, writeFile } = await import("@/workspace/storage/working-tree");

    await initRepository(workspaceId, id);
    // A clone says where it came from, and a copy with no origin is taken for an old one.
    const { writeOrigin } = await importActual<typeof RemoteModule>();
    await writeOrigin(workspaceId, id, origin as Repository);
    await writeFile(workspaceId, id, "shop.design.yaml", design.text);
    await writeFile(workspaceId, id, "kzkt.config.yaml", "ignore:\n  - call.without-timeout\n");
    const oid = await commit(workspaceId, id, "Add the shop", {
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
    Object.assign(design, { workspaceId, repositoryId: id });
    await writeOnProvider(workspaceId, id, "experiment", "ignore: []\n");
  },
  fetchRemote: async () => {
    if (provider.nextMainConfig === undefined) return;
    await writeOnProvider(design.workspaceId, design.repositoryId, "main", provider.nextMainConfig);
    provider.nextMainConfig = undefined;
  },
}));

import { readFileSync } from "node:fs";

import { RepositoryDesign } from "@/components/workspace/repository-design";

design.text = readFileSync("designs-template/shop.design.yaml", "utf8").replaceAll(
  /^ {4}timeoutMs: \d+\n/gm,
  "",
);

const openFromProvider = async (workspaceId: string) => {
  render(
    <RepositoryDesign
      workspaceId={workspaceId}
      origin={{ gitProvider: "github", host: "github.com", projectPath: "acme/infra" }}
      designPath={DESIGN_PATH}
      design="shop"
      defaultBranch="main"
      author={{ name: "Ada", email: "ada@example.com" }}
      account={null}
    />,
  );
  await screen.findByRole("button", { name: "Ignored (1)" }, { timeout: 10_000 });
};

const issueRow = () => screen.queryByRole("button", { name: TITLE });

describe("a design with a remote whose project switches a rule off", () => {
  it("reads the file of the clone at open", async () => {
    await openFromProvider("ignored-remote-open");

    expect(issueRow()).toBeNull();
  });

  it("takes the new list that a sync brings, where the design did not change", async () => {
    const user = userEvent.setup();
    await openFromProvider("ignored-remote-sync");

    provider.nextMainConfig = NOTHING_OFF;
    await user.click(screen.getByRole("button", { name: "Sync" }));

    await screen.findByRole("button", { name: TITLE }, { timeout: 10_000 });
    expect(screen.queryByRole("button", { name: /^Ignored/ })).toBeNull();
  });

  it("reads the file of the branch that the board goes to", async () => {
    const user = userEvent.setup();
    await openFromProvider("ignored-remote-branch");

    await user.click(screen.getByRole("button", { name: "Go to experiment" }));
    await screen.findByRole("button", { name: TITLE }, { timeout: 10_000 });
    expect(screen.queryByRole("button", { name: /^Ignored/ })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Go to main" }));
    await waitFor(
      () => {
        expect(screen.getByRole("button", { name: "Ignored (1)" })).toBeInTheDocument();
      },
      { timeout: 10_000 },
    );
    expect(issueRow()).toBeNull();
  });

  it("says nothing is switched off where the sync brings a file with an error", async () => {
    const user = userEvent.setup();
    await openFromProvider("ignored-remote-broken");

    provider.nextMainConfig = SWITCHED_OFF.replace("ignore", "ignored");
    await user.click(screen.getByRole("button", { name: "Sync" }));

    await screen.findByText(/which this build does not read/, {}, { timeout: 10_000 });
    expect(issueRow()).toBeInTheDocument();
  });
});
