import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { NewDesignInRepository } from "@/components/git-provider/new-design-in-repository";
import { DesignNameTakenError } from "@/workspace/design-name-taken";

const createDesignInRepository = vi.hoisted(() => vi.fn());
vi.mock("@/workspace/storage/new-design", () => ({ createDesignInRepository }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const createWith = async (error: Error) => {
  createDesignInRepository.mockRejectedValue(error);
  const user = userEvent.setup();
  render(
    <NewDesignInRepository
      workspaceId="store"
      author={{ name: "Ada", email: "ada@example.com" }}
      repository={{ gitProvider: "github", host: "github.com", projectPath: "acme/platform" }}
      branch="main"
    />,
  );
  await user.click(screen.getByRole("button", { name: "New design" }));
  await user.type(screen.getByRole("textbox", { name: "Title" }), "Checkout");
  await user.click(screen.getByRole("button", { name: "Create" }));
  await screen.findByText(error.message);
};

const barTone = () =>
  screen.getByRole("dialog").querySelector("[data-slot=dialog-header]")?.getAttribute("data-tone");

describe("a new design in a repository that cannot be made", () => {
  it("keeps a neutral bar and marks the field where the name is taken", async () => {
    await createWith(
      new DesignNameTakenError("This repository already has a design called checkout."),
    );

    expect(barTone()).toBe("neutral");
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveAccessibleDescription(
      /already has a design called checkout/,
    );
  });

  it("turns its bar red where the whole action failed", async () => {
    await createWith(new Error("The repository cannot be reached."));

    expect(barTone()).toBe("destructive");
    expect(screen.getByRole("textbox", { name: "Title" })).not.toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });
});
