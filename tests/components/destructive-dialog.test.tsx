import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { DestructiveDialog } from "@/components/ui/dialog";

const renderDialog = (onConfirm: () => void, confirmPhrase?: string) =>
  render(
    <DestructiveDialog
      trigger={<button type="button">Remove</button>}
      title="Remove this?"
      consequences="It goes."
      confirmLabel="Remove it"
      pendingLabel="Removing…"
      onConfirm={onConfirm}
      {...(confirmPhrase !== undefined && { confirmPhrase })}
    />,
  );

/** Opens the dialog the way a keyboard does: Enter on the button that asks. */
const openByKeyboard = async () => {
  const user = userEvent.setup();
  screen.getByRole("button", { name: "Remove" }).focus();
  await user.keyboard("{Enter}");
  await screen.findByRole("dialog");
  return user;
};

describe("a confirm dialog", () => {
  it("starts on Cancel, so that a second Enter removes nothing", async () => {
    const onConfirm = vi.fn();
    renderDialog(onConfirm);
    const user = await openByKeyboard();

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    });
    await user.keyboard("{Enter}");

    expect(onConfirm).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("starts in the field where a name must be typed", async () => {
    renderDialog(vi.fn(), "checkout");
    await openByKeyboard();

    await waitFor(() => {
      expect(screen.getByRole("textbox")).toHaveFocus();
    });
  });
});
