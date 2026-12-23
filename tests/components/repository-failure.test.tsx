import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { RepositoryFailure } from "@/components/canvas/repository-failure";

const binding = vi.hoisted(() => ({
  snapshot: { state: "saved", failure: undefined as string | undefined, branch: "main" },
  sync: vi.fn(() => Promise.resolve("current")),
  bundle: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/components/canvas/design-provider", () => ({
  useRepositoryBinding: () => binding,
}));

const showWith = (state: string, failure?: string) => {
  binding.snapshot = { state, failure, branch: "main" };
  render(<RepositoryFailure />);
};

describe("what the repository popover says when something is wrong", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("offers to try again, and keeps the provider's words, when it cannot reach the repository", async () => {
    showWith("unreachable", "HTTP Error: 502 Bad Gateway");

    expect(screen.getByText(/Your changes are safe in this browser/)).toBeVisible();
    expect(screen.getByText("HTTP Error: 502 Bad Gateway")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(binding.sync).toHaveBeenCalled();
  });

  it("offers the choice of a version where the edits were not reapplied", async () => {
    showWith("conflicted", "main is at 1a2b3c4 on the remote and this clone has work of its own.");

    await userEvent.click(screen.getByRole("button", { name: "Choose a version" }));

    expect(binding.sync).toHaveBeenCalled();
  });

  it("offers a backup where the browser's storage refused a write", async () => {
    showWith("unreachable", "Could not write to this browser's storage: quota exceeded");

    await userEvent.click(screen.getByRole("button", { name: "Download backup" }));

    expect(binding.bundle).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("says nothing where the state is fine", () => {
    showWith("saved");

    expect(screen.queryByRole("button")).toBeNull();
  });
});
