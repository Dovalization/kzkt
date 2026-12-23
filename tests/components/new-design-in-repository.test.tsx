import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { NewDesignInRepository } from "@/components/git-provider/new-design-in-repository";
import { AppFailure } from "@/shared/errors/app-failure";

const createDesignInRepository = vi.hoisted(() => vi.fn());
vi.mock("@/workspace/storage/new-design", () => ({ createDesignInRepository }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/designs",
  useSearchParams: () => new URLSearchParams(),
}));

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
  await screen.findByRole("alert");
};

const barTone = () =>
  screen.getByRole("dialog").querySelector("[data-slot=dialog-header]")?.getAttribute("data-tone");

describe("a new design in a repository that cannot be made", () => {
  it("keeps a neutral bar and marks the field where the name is taken", async () => {
    await createWith(new AppFailure("name-taken", { designName: "checkout" }));

    expect(barTone()).toBe("neutral");
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveAccessibleDescription(
      /There is a design called checkout already/,
    );
  });

  it("says why the whole action failed above its buttons, its title bar neutral", async () => {
    await createWith(new Error("The repository cannot be reached."));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Could not create the designSomething unexpected went wrong.Try again, or reload the page.",
    );
    expect(screen.getByRole("alert")).toHaveTextContent("The repository cannot be reached.");
    expect(barTone()).toBe("neutral");
    expect(screen.getByRole("textbox", { name: "Title" })).not.toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });
});
