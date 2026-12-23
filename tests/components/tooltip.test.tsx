import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Noted } from "@/components/ui/noted";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";

const NOTE = "The share of requests that fail.";

const openInADialog = () => {
  render(
    <Dialog defaultOpen>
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

const note = () => document.querySelector('[data-slot="tooltip-content"]');

describe("a note inside a popover", () => {
  it("closes on Escape and leaves the popover", async () => {
    render(
      <Popover defaultOpen>
        <PopoverTrigger>Open</PopoverTrigger>
        <PopoverContent>
          <PopoverTitle>Settings</PopoverTitle>
          <Noted note={NOTE}>errors</Noted>
        </PopoverContent>
      </Popover>,
    );
    screen.getByText("errors").focus();
    await waitFor(() => {
      expect(note()).not.toBeNull();
    });

    await userEvent.keyboard("{Escape}");

    await waitFor(() => {
      expect(note()).toBeNull();
    });
    expect(screen.getByRole("dialog", { name: "Settings" })).toBeInTheDocument();
  });
});
