import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Noted } from "@/components/ui/noted";

const NOTE = "The share of requests that fail.";

const openInADialog = () => {
  render(
    <Dialog open>
      <DialogContent>
        <DialogTitle>Settings</DialogTitle>
        <Noted note={NOTE}>errors</Noted>
      </DialogContent>
    </Dialog>,
  );
};

describe("a note inside a dialog", () => {
  it("opens for the keyboard, and Escape closes it and leaves the dialog", async () => {
    openInADialog();
    screen.getByText("errors").focus();
    await waitFor(() => {
      expect(document.querySelector('[data-slot="tooltip-content"]')).not.toBeNull();
    });

    await userEvent.keyboard("{Escape}");

    await waitFor(() => {
      expect(document.querySelector('[data-slot="tooltip-content"]')).toBeNull();
    });
    expect(screen.getByRole("dialog", { name: "Settings" })).toBeInTheDocument();
  });

  it("is the description of what it explains, open or not", () => {
    openInADialog();

    expect(screen.getByText("errors")).toHaveAccessibleDescription(NOTE);
  });
});
