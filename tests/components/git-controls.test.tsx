import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { initialSnapshot } from "@/components/canvas/repository-snapshot";
import { writePublishReturn } from "@/components/workspace/publish-return";
import { succeed } from "@/shared/utils/result";

import type { BoundRepository } from "@/components/canvas/design-provider";

const bound = vi.hoisted(() => ({
  repository: null as BoundRepository | null,
  selectPanel: vi.fn(),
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
  // The panel reads the design only to export it, which no test here does.
  useDesignStore: () => ({ getState: () => ({}) }),
}));

import { GitControls } from "@/components/canvas/git-controls";
import { openGitPanel } from "@/components/canvas/git-panel-request";

/** A bound repository with nothing pending, which is all the item reads before a press. */
const toCleanRepository = (hasRemote: boolean): BoundRepository =>
  ({
    snapshot: initialSnapshot("", "main", hasRemote),
    draftMessage: () => ({ subject: "Update checkout", body: "" }),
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
