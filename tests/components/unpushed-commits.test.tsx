import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { UnpushedCommits } from "@/components/workspace/unpushed-commits";

import type { Repository } from "@/workspace/repository";

/** A person who disconnected learns that the work in this browser is still here. */

const countCommitsAhead = vi.fn<(store: string, id: string, branch: string) => Promise<number>>();
const readCurrentBranch = vi.fn<() => Promise<string | undefined>>();
const query = { text: "" };

vi.mock("@/workspace/storage/refs", () => ({
  countCommitsAhead: (store: string, id: string, branch: string) =>
    countCommitsAhead(store, id, branch),
  readCurrentBranch: () => readCurrentBranch(),
}));
vi.mock("@/workspace/storage/workspace", () => ({
  findCloneId: (_store: string, { projectPath }: Repository) =>
    Promise.resolve(`the folder of ${projectPath}`),
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(query.text) }));

const ORIGIN = { gitProvider: "github", host: "github.com", projectPath: "acme/designs" };
const FOLDER = "the folder of acme/designs";

const renderCount = () => render(<UnpushedCommits workspaceId="ada" origin={ORIGIN} />);

beforeEach(() => {
  query.text = "";
  readCurrentBranch.mockReset().mockResolvedValue("main");
  countCommitsAhead.mockReset();
});

describe("commits that a person has not pushed", () => {
  it.each([
    [1, "1 commit not pushed yet."],
    [2, "2 commits not pushed yet."],
  ])("counts %i", async (count, sentence) => {
    countCommitsAhead.mockResolvedValue(count);
    renderCount();

    expect(await screen.findByText(sentence)).toBeDefined();
    expect(countCommitsAhead).toHaveBeenCalledWith("ada", FOLDER, "main");
  });

  it("counts the branch that the address names", async () => {
    query.text = "branch=feat%2Fx";
    countCommitsAhead.mockResolvedValue(1);
    renderCount();

    await screen.findByText("1 commit not pushed yet.");
    expect(countCommitsAhead).toHaveBeenCalledWith("ada", FOLDER, "feat/x");
  });

  it("says nothing where this browser has no copy, or every commit was pushed", async () => {
    readCurrentBranch.mockRejectedValue(new Error("no repository"));
    const { container, unmount } = renderCount();
    await vi.waitFor(() => {
      expect(readCurrentBranch).toHaveBeenCalled();
    });
    expect(container.textContent).toBe("");
    unmount();

    readCurrentBranch.mockResolvedValue("main");
    countCommitsAhead.mockResolvedValue(0);
    const pushed = renderCount();
    await vi.waitFor(() => {
      expect(countCommitsAhead).toHaveBeenCalled();
    });
    expect(pushed.container.textContent).toBe("");
  });
});
