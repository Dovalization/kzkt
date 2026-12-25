import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ListedDesign } from "@/workspace/storage/listed-designs";

const store = vi.hoisted(() => ({
  listed: [] as unknown[],
  isCloned: false,
  ensureClone: vi.fn<() => Promise<{ isCloned: boolean }>>(),
  fetchRemote: vi.fn<() => Promise<void>>(),
  tip: "a",
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/designs/github.com/acme/designs",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/workspace/storage/listed-designs", () => ({
  readListedDesigns: () => Promise.resolve(store.listed),
}));
vi.mock("@/workspace/storage/refs", () => ({
  readRemoteTrackingOid: () => Promise.resolve(store.tip),
}));
vi.mock("@/workspace/storage/remote", () => ({ fetchRemote: store.fetchRemote }));
vi.mock("@/workspace/storage/workspace", () => ({
  findCloneId: () => Promise.resolve("designs"),
  ensureClone: store.ensureClone,
}));

import { RepositoryDesigns } from "@/components/workspace/repository-designs";

const REPOSITORY = {
  gitProvider: "github",
  host: "github.com",
  projectPath: "acme/designs",
} as const;
const toDesign = (name: string, title: string, over: Partial<ListedDesign> = {}): ListedDesign => ({
  path: `${name}.design.yaml`,
  text: `schema: kzkt/design@1\ntitle: ${title}\nnodes: {}\nedges: {}\n`,
  work: undefined,
  place: "at-provider",
  branch: undefined,
  openOn: undefined,
  ...over,
});
const renderList = () =>
  render(
    <RepositoryDesigns
      workspaceId="ada"
      origin={REPOSITORY}
      defaultBranch="main"
      repository={REPOSITORY}
    />,
  );
const findRow = async (title: string) => {
  const row = (await screen.findByText(title)).closest("li");
  if (row === null) throw new Error(`No row for ${title}.`);
  return within(row);
};

beforeEach(() => {
  Object.assign(store, { listed: [toDesign("plan", "Plan")], isCloned: false, tip: "a" });
  store.ensureClone
    .mockReset()
    .mockImplementation(() => Promise.resolve({ isCloned: store.isCloned }));
  store.fetchRemote.mockReset().mockResolvedValue();
});

describe("the list of designs of a repository", () => {
  it("shows the last list at once, and then what the provider has", async () => {
    const answer: { give?: () => void } = {};
    store.fetchRemote.mockImplementation(async () => {
      await new Promise<void>((resolve) => {
        answer.give = resolve;
      });
      store.listed = [toDesign("plan", "Plan by Bea")];
    });
    renderList();
    expect(await screen.findByText("Plan")).toBeVisible();
    expect(await screen.findByRole("button", { name: "Checking…" })).toBeDisabled();

    answer.give?.();
    expect(await screen.findByText("Plan by Bea")).toBeVisible();
    expect(screen.queryByText("Plan")).toBeNull();
    expect(await screen.findByRole("button", { name: "Check for changes" })).toBeEnabled();
    expect(store.fetchRemote).toHaveBeenCalledTimes(1);
  });

  it("does not ask again straight after the first copy", async () => {
    store.isCloned = true;
    renderList();
    expect(await screen.findByRole("button", { name: "Check for changes" })).toBeEnabled();
    expect(store.fetchRemote).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Check for changes" }));
    store.isCloned = false;
    await waitFor(() => expect(screen.getByRole("button", { name: /Check/ })).toBeEnabled());
  });

  it("keeps the last list where the provider does not answer, says so, and asks again", async () => {
    store.fetchRemote.mockRejectedValueOnce(
      Object.assign(new Error("HTTP Error: 503"), { code: "HttpError", data: { statusCode: 503 } }),
    );
    renderList();
    expect(await screen.findByText(/This list can be old\.$/)).toBeVisible();
    expect(screen.getByText("Plan")).toBeVisible();

    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/This list can be old/)).toBeNull());
    expect(store.fetchRemote).toHaveBeenCalledTimes(2);
  });

  it("says of each design what the provider does not have", async () => {
    store.listed = [
      toDesign("plan", "Plan"),
      toDesign("a", "Edited", { work: "uncommitted" }),
      toDesign("b", "Committed", { work: "not-pushed" }),
      toDesign("c", "New here", { work: "uncommitted", place: "only-here" }),
      toDesign("d", "Gone there", { work: "not-pushed", place: "deleted-at-provider" }),
      toDesign("e", "On sale", { branch: "sale", openOn: "sale" }),
    ];
    renderList();
    const plan = await findRow("Plan");
    expect(plan.queryByText(/Uncommitted|pushed|browser|Deleted/)).toBeNull();
    expect((await findRow("Edited")).getByText("Uncommitted")).toBeVisible();
    expect((await findRow("Committed")).getByText("Not pushed")).toBeVisible();
    const fresh = await findRow("New here");
    expect(fresh.getByText("Only in this browser")).toBeVisible();
    expect(fresh.queryByText("Uncommitted")).toBeNull();
    const gone = await findRow("Gone there");
    expect(gone.getByText("Deleted in the repository")).toBeVisible();
    expect(gone.getByText("Not pushed")).toBeVisible();
    const sale = await findRow("On sale");
    expect(sale.getByText("sale")).toBeVisible();
    expect(sale.getByRole("link").getAttribute("href")).toMatch(/\/-\/e\?branch=sale$/);
  });
});

describe("the designs of a repository that does not answer", () => {
  it("say what GitHub answered, and are asked for again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    store.ensureClone.mockRejectedValueOnce({
      code: "HttpError",
      data: { statusCode: 503, response: "Unavailable.", isFromGitProvider: true },
    });
    renderList();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not list the designsGitHub is not available.");
    expect(alert).toHaveTextContent("503 Service Unavailable");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("button", { name: "Check for changes" })).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
