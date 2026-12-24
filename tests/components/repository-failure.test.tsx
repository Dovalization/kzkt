import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { RepositoryFailure } from "@/components/canvas/repository-failure";
import { toAppError } from "@/shared/errors/to-app-error";

import type { RepositoryProblem } from "@/components/canvas/repository-snapshot";

const binding = vi.hoisted(() => ({
  snapshot: {} as object,
  home: {
    remote: {
      gitProvider: "github",
      host: "github.com",
      projectPath: "ada/designs",
      branch: "main",
    },
  },
  sync: vi.fn(() => Promise.resolve("current")),
  push: vi.fn(() => Promise.resolve(true)),
  bundle: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/components/canvas/design-provider", () => ({
  useRepositoryBinding: () => binding,
  useDesignStore: () => undefined,
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/designs/github.com/ada/designs/checkout",
  useSearchParams: () => new URLSearchParams(),
}));

const showWith = (state: string, failure?: RepositoryProblem) => {
  binding.snapshot = { state, failure, branch: "main", commitsAhead: 1, changes: [] };
  render(<RepositoryFailure />);
};

const answerOf = (statusCode: number, response: string) =>
  toAppError(
    { code: "HttpError", data: { statusCode, response, isFromGitProvider: true } },
    { gitProviderName: "GitHub" },
  );

describe("what the repository popover says when something is wrong", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("offers to try again, which syncs and then pushes what was not sent", async () => {
    showWith("unreachable", { step: "push", error: answerOf(503, "Unavailable") });

    expect(screen.getByText(/GitHub is not available\. Your changes are safe/)).toBeVisible();
    expect(screen.getByText("503 Service Unavailable")).toBeVisible();
    expect(screen.getByRole("button", { name: "Copy details" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => {
      expect(binding.push).toHaveBeenCalled();
    });
    expect(binding.sync).toHaveBeenCalled();
  });

  it("offers to reconnect where a second try is refused in the same way", () => {
    showWith("unreachable", { step: "push", error: answerOf(401, "Bad credentials") });

    expect(screen.getByRole("link", { name: "Reconnect GitHub" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("offers the choice of a version after a push that the remote refused", async () => {
    showWith("behind");

    await userEvent.click(screen.getByRole("button", { name: "Choose a version" }));

    expect(binding.sync).toHaveBeenCalled();
  });

  it("offers a backup where the browser's storage refused a write", async () => {
    const error = toAppError(new DOMException("No space.", "QuotaExceededError"));
    showWith("unreachable", { step: "save", error });

    expect(screen.getByText(/This browser has no space left/)).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Download backup" }));

    expect(binding.bundle).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("says nothing where the state is fine", () => {
    showWith("saved");

    expect(screen.queryByRole("button")).toBeNull();
  });
});
