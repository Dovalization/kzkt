import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Toaster } from "@/components/ui/toast";
import { showFailure } from "@/components/workspace/show-failure";
import { AppFailure } from "@/shared/errors/app-failure";
import { toAppError } from "@/shared/errors/to-app-error";

/** The red message about something that failed while a person works. */

const REPOSITORY = {
  gitProvider: "github",
  host: "github.com",
  projectPath: "ada/designs",
} as const;

const answerOf = (statusCode: number, response: string) =>
  toAppError(
    { code: "HttpError", data: { statusCode, response, isFromGitProvider: true } },
    { gitProviderName: "GitHub" },
  );

/** Each test has its own title, because the messages of the page outlive a test. */
const findCard = async (title: string): Promise<HTMLElement> => {
  const titles = await screen.findAllByText(title);
  const card = titles
    .map((node) => node.closest<HTMLElement>("[data-slot=toast]"))
    .find((each) => each !== null);
  if (!card) throw new Error("the message should be in a toast");
  return card;
};

const buttonsOf = (card: HTMLElement) =>
  [...card.querySelectorAll("[data-slot=toast-action]")].map((button) => button.textContent);

beforeEach(() => {
  window.history.replaceState(null, "", "/designs/local/public/checkout");
});

describe("showFailure", () => {
  it("says what failed, why, what to do and what was answered, and tries again", async () => {
    render(<Toaster />);
    const onRetry = vi.fn();
    showFailure({
      title: "Could not sync",
      error: answerOf(503, "No server is available."),
      repository: REPOSITORY,
      steps: { retry: { children: "Try again", onClick: onRetry } },
    });

    const card = await findCard("Could not sync");
    expect(card).toHaveTextContent("GitHub is not available.Wait a moment, then try again.");
    expect(card).toHaveTextContent("503 Service Unavailable");
    expect(card).toHaveTextContent("Copy details");

    const step = card.querySelector("[data-slot=toast-action]");
    if (step === null) throw new Error("the message should have a step");
    await userEvent.click(step);
    expect(onRetry).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(card).not.toBeInTheDocument();
    });
  });

  it("offers the step of the error where the caller has none for it", async () => {
    render(<Toaster />);
    showFailure({
      title: "Could not pull",
      error: answerOf(401, "Bad credentials"),
      repository: REPOSITORY,
      steps: { retry: { children: "Try again", onClick: vi.fn() } },
    });

    expect(buttonsOf(await findCard("Could not pull"))).toEqual(["Reconnect GitHub"]);
  });

  it("has no button for a step that nobody can take there, and no line that adds nothing", async () => {
    render(<Toaster />);
    showFailure({
      title: "Could not keep it",
      error: toAppError(new AppFailure("change-in-progress")),
    });

    const card = await findCard("Could not keep it");
    expect(buttonsOf(card)).toEqual([]);
    expect(card.querySelector("[data-slot=failure-detail]")).toBeNull();
  });

  it("copies the details without the name", async () => {
    const user = userEvent.setup();
    render(<Toaster />);
    showFailure({
      title: { action: "Could not delete", name: "sale-prep", thing: "the branch" },
      error: answerOf(503, "No server is available."),
    });

    const card = await findCard("Could not delete sale-prep");
    const copy = [...card.querySelectorAll("button")].find((each) =>
      each.textContent.includes("Copy details"),
    );
    if (!copy) throw new Error("the message should have a copy");
    await user.click(copy);

    const copied = await navigator.clipboard.readText();
    expect(copied).toContain("Could not delete the branch");
    expect(copied).toContain("No server is available.");
    expect(copied).not.toContain("sale-prep");
  });
});
