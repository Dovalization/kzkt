import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { BranchDialog } from "@/components/canvas/branch-dialog";
import { AppFailure } from "@/shared/errors/app-failure";

vi.mock("next/navigation", () => ({
  usePathname: () => "/designs/local/public/checkout",
  useSearchParams: () => new URLSearchParams(),
}));

const onSwitch = vi.fn();

const open = async (
  onStart: (name: string, from: string) => Promise<void>,
  branches = ["main", "scale-up"],
) => {
  const user = userEvent.setup();
  render(
    <BranchDialog
      current="main"
      branches={branches}
      isDirty={false}
      suggested="more-replicas"
      onStart={onStart}
      onSwitch={onSwitch}
      trigger={<button type="button">New branch</button>}
    />,
  );
  await user.click(screen.getByRole("button", { name: "New branch" }));
  return user;
};

const submit = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole("button", { name: "Create branch" }));

const barTone = () =>
  screen.getByRole("dialog").querySelector("[data-slot=dialog-header]")?.getAttribute("data-tone");

describe("BranchDialog", () => {
  it("closes when the branch is made", async () => {
    const onStart = vi.fn(async () => {});
    const user = await open(onStart);

    await submit(user);

    expect(onStart).toHaveBeenCalledWith("more-replicas", "main");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it("stays open with the reason when the branch cannot be made, and its title bar is neutral", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const user = await open(vi.fn(async () => Promise.reject(new Error("The disk is full."))));

    await submit(user);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not create the branch");
    expect(alert).toHaveTextContent("The disk is full.");
    expect(screen.getByRole("textbox", { name: /Name/ })).toHaveValue("more-replicas");
    expect(barTone()).toBe("neutral");
  });

  it("offers the switch where the branch was made and only the switch failed", async () => {
    const notSwitched = new AppFailure("branch-not-switched", { branch: "more-replicas" });
    const user = await open(vi.fn(async () => Promise.reject(notSwitched)));

    await submit(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not switch to the branchmore-replicas was created",
    );
    await user.click(screen.getByRole("button", { name: "Switch branch" }));

    expect(onSwitch).toHaveBeenCalledWith("more-replicas");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it("refuses a name that is taken as a fault of the field", async () => {
    const onStart = vi.fn(async () => {});
    const user = await open(onStart);

    await user.clear(screen.getByRole("textbox", { name: /Name/ }));
    await user.type(screen.getByRole("textbox", { name: /Name/ }), "scale-up");
    await submit(user);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "There is already a branch called scale-up.",
    );
    expect(barTone()).toBe("neutral");
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveAccessibleDescription(
      /already a branch called scale-up/,
    );
    expect(onStart).not.toHaveBeenCalled();
  });

  it("jumps to a branch by the first letters typed, and starts from it", async () => {
    const onStart = vi.fn(async () => {});
    const user = await open(onStart, ["main", "release-2", "scale-up"]);

    screen.getByRole("combobox", { name: "From" }).focus();
    await user.keyboard("rel");
    await submit(user);

    expect(onStart).toHaveBeenCalledWith("more-replicas", "release-2");
  });
});
