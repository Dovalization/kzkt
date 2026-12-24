import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it, vi } from "vitest";

import { initialSnapshot } from "@/components/canvas/repository-snapshot";
import { writePublishReturn } from "@/components/workspace/publish-return";
import { succeed } from "@/shared/utils/result";

import type { BoundRepository } from "@/components/canvas/design-provider";

const bound = vi.hoisted(() => ({
  repository: null as BoundRepository | null,
  document: {},
  selectPanel: vi.fn(),
  readAgain: vi.fn(() => Promise.resolve()),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {} }),
  usePathname: () => "/designs/local/public/checkout",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/designs/actions", () => ({
  fetchPublishTargets: () => Promise.resolve(succeed({ kind: "unavailable" })),
}));

// A branch without this design offers History, which lives outside this item.
vi.mock("@/components/canvas/bottom-panel", () => ({
  useBottomPanel: () => ({ select: bound.selectPanel }),
}));

vi.mock("@/components/canvas/design-provider", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useRepositoryBinding: () => bound.repository,
  // The panel reads the design only to export it.
  useDesignStore: () => ({ getState: () => bound.document }),
}));

import { GitControls } from "@/components/canvas/git-controls";
import { openGitPanel } from "@/components/canvas/git-panel-request";

/** A bound repository with nothing pending, which is all the item reads before a press. */
const toCleanRepository = (hasRemote: boolean): BoundRepository =>
  ({
    snapshot: initialSnapshot("", "main", hasRemote),
    draftMessage: () => ({ subject: "Update checkout", body: "" }),
    readAgain: bound.readAgain,
    home: { repositoryId: "checkout", workspaceId: "~shared", designPath: "checkout.design.yaml" },
  }) as unknown as BoundRepository;

describe("the git item, with nothing pending", () => {
  it("says Saved for a repository with no remote, because nothing was pushed", () => {
    bound.repository = toCleanRepository(false);
    render(<GitControls />);

    expect(screen.getByRole("button", { name: "Saved — main" })).toBeInTheDocument();
  });

  it("says Pushed for a repository with a remote", () => {
    bound.repository = toCleanRepository(true);
    render(<GitControls />);

    expect(screen.getByRole("button", { name: "Pushed — main" })).toBeInTheDocument();
  });
});

describe("the git item, where other designs of the repository have changes", () => {
  const ORDERS = { path: "systems/orders.design.yaml", kind: "modified" } as const;

  const openPanelOn = async (over: Partial<BoundRepository["snapshot"]>) => {
    const repository = toCleanRepository(true);
    const remote = { gitProvider: "github", host: "github.com", projectPath: "acme/designs" };
    const home = { ...repository.home, remote: { ...remote, defaultBranch: "main" } };
    const snapshot = { ...repository.snapshot, branches: ["main", "sale"], ...over };
    bound.repository = { ...repository, home, snapshot } as unknown as BoundRepository;
    render(<GitControls />);
    await userEvent.click(screen.getByRole("button", { name: / — / }));
  };

  it("names them with the way to each, and offers no commit of them", async () => {
    const gone = { path: "old.design.yaml", kind: "deleted" } as const;
    await openPanelOn({ otherChanges: [ORDERS, gone] });

    const list = screen.getByRole("list", { name: "Not committed in other designs" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    const link = within(list).getByRole("link", { name: ORDERS.path });
    expect(link).toHaveAttribute("href", "/designs/github.com/acme/designs/-/systems/orders");
    expect(within(list).queryByRole("link", { name: gone.path })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Commit on/ })).toBeNull();
  });

  it("asks for them each time that it opens", async () => {
    bound.readAgain.mockClear();
    await openPanelOn({});
    expect(bound.readAgain).toHaveBeenCalledTimes(1);
  });

  it("leads to them on the branch that the files are on", async () => {
    await openPanelOn({ branch: "sale", otherChanges: [ORDERS] });
    expect(screen.getByRole("link", { name: ORDERS.path }).getAttribute("href")).toMatch(
      /orders\?branch=sale$/,
    );
  });

  it("holds a switch back, and says for which design", async () => {
    await openPanelOn({ otherChanges: [ORDERS] });
    await userEvent.click(screen.getByRole("button", { name: "main" }));

    expect(screen.getByRole("button", { name: /^local only\s*sale$/ })).toBeDisabled();
    expect(
      screen.getByText("Commit your changes to systems/orders to switch to another branch."),
    ).toBeVisible();
  });
});

describe("the git item, asked for by a message", () => {
  it("opens its panel, where the commit form is", async () => {
    bound.repository = toCleanRepository(false);
    render(<GitControls />);

    act(() => {
      openGitPanel();
    });

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });
});

describe("the title bar of the repository popover", () => {
  it("closes the popover when History is opened from it", async () => {
    const repository = toCleanRepository(false);
    bound.repository = { ...repository, snapshot: { ...repository.snapshot, state: "absent" } };
    render(<GitControls />);
    await userEvent.click(screen.getByRole("button", { name: / — main$/ }));

    await userEvent.click(screen.getByRole("button", { name: "Open History" }));

    expect(bound.selectPanel).toHaveBeenCalledWith("history");
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Open History" })).toBeNull();
    });
  });

  it.each([
    ["unreachable", "status-saturated"],
    ["not-connected", "status-saturated"],
    ["behind", "warning"],
    ["absent", "warning"],
    ["saved", undefined],
  ] as const)("takes its colour from a %s repository", async (state, tone) => {
    const repository = toCleanRepository(false);
    bound.repository = { ...repository, snapshot: { ...repository.snapshot, state } };
    render(<GitControls />);

    await userEvent.click(screen.getByRole("button", { name: / — main$/ }));

    const bar = document.querySelector("[data-slot=panel-card-header]");
    expect(bar?.getAttribute("data-tone") ?? undefined).toBe(tone);
  });
});

describe("the git item, after a trip to connect", () => {
  it("opens Publish again on the design where it was open, and only once", async () => {
    bound.repository = toCleanRepository(false);
    writePublishReturn("/designs/local/public/checkout");
    const { unmount } = render(<GitControls />);

    expect(await screen.findByRole("dialog", { name: "Publish this design" })).toBeInTheDocument();
    unmount();

    render(<GitControls />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does not open it again each time that the panel opens", async () => {
    const user = userEvent.setup();
    bound.repository = toCleanRepository(false);
    writePublishReturn("/designs/local/public/checkout");
    render(<GitControls />);

    await screen.findByRole("dialog", { name: "Publish this design" });
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Publish this design" })).toBeNull();
    });
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Saved — main" }));

    expect(screen.queryByRole("dialog", { name: "Publish this design" })).toBeNull();
  });

  it("does not open it on another design", () => {
    bound.repository = toCleanRepository(false);
    writePublishReturn("/designs/local/public/another");
    render(<GitControls />);

    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("the export of the design on the board", () => {
  it("downloads it under the name of its file, and with no scenario in it", async () => {
    const user = userEvent.setup();
    const createObjectURL = vi.fn<(blob: Blob) => string>().mockReturnValue("blob:design");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const downloadedNames: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloadedNames.push(this.download);
    });
    bound.repository = toCleanRepository(false);
    bound.document = {
      design: buildSeedDesign(() => "client", "Checkout"),
      workload: buildDefaultWorkload("client"),
    };
    render(<GitControls />);

    await user.click(screen.getByRole("button", { name: "Saved — main" }));
    await user.click(await screen.findByRole("button", { name: "Export design file" }));
    const download = await screen.findByRole("button", { name: "Download" });
    await waitFor(() => {
      expect(download).toBeEnabled();
    });
    await user.click(download);

    expect(downloadedNames).toEqual(["checkout.design.yaml"]);
    const [[savedBlob] = []] = createObjectURL.mock.calls;
    const text = await savedBlob?.text();
    expect(text).toMatch(/^schema: kzkt\/design@\d+$/m);
    expect(text).toMatch(/^title: Checkout$/m);
    expect(text).not.toMatch(/scenario/i);
  });
});
