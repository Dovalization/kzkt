import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { BranchDialog } from "@/components/canvas/branch-dialog";

const open = async (onStart: (name: string, from: string) => Promise<void>) => {
  const user = userEvent.setup();
  render(
    <BranchDialog
      current="main"
      branches={["main", "scale-up"]}
      isDirty={false}
      suggested="more-replicas"
      onStart={onStart}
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

  it("stays open, red, with the reason, when the branch cannot be made", async () => {
    const user = await open(vi.fn(async () => Promise.reject(new Error("The disk is full."))));

    await submit(user);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not create more-replicas. The disk is full.",
    );
    expect(screen.getByRole("textbox", { name: /Name/ })).toHaveValue("more-replicas");
    expect(barTone()).toBe("destructive");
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
});
