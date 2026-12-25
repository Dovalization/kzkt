import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { LegendPopover } from "@/components/canvas/legend-popover";

const openHelp = async () => {
  render(<LegendPopover />);
  await userEvent.click(screen.getByRole("button", { name: "Help" }));
};

const openShortcuts = async () => {
  await openHelp();
  await userEvent.click(await screen.findByRole("tab", { name: "Shortcuts" }));
};

/**
 * A drag on open board draws a marquee, and the wheel pans. Neither was in the legend, so a
 * first user who dragged to pan got a rectangle and had nowhere to read why.
 */
describe("the shortcuts in the legend", () => {
  it("name the marquee and the pan, in the glossary's words", async () => {
    await openShortcuts();

    const marqueeRow = (await screen.findByText("Select several")).parentElement;
    const panRow = screen.getByText("Pan").parentElement;

    expect(marqueeRow).toHaveTextContent("Drag on open board");
    expect(panRow).toHaveTextContent("Wheel");
  });

  it("say which gesture zooms, in the same words as the pan", async () => {
    /*
     * The board reads Ctrl or Cmd with the wheel, and a pinch, as a zoom about the pointer. Ctrl or
     * Cmd with + or − zooms about the middle. The wheel alone pans. No row calls the wheel "Scroll".
     */
    await openShortcuts();

    const pointerRow = (await screen.findByText("Zoom")).parentElement;
    const middleRow = screen.getByText("Zoom at the middle").parentElement;
    const trackpadRow = screen.getByText("Zoom on a trackpad").parentElement;

    expect(pointerRow).toHaveTextContent("CtrlWheel");
    expect(trackpadRow).toHaveTextContent("Pinch");
    expect(middleRow).toHaveTextContent("Ctrl+−");
    expect(screen.queryByText("Scroll")).not.toBeInTheDocument();
  });
});

/** The board draws these, and Help is where a user looks to decode them (UI-33). */
describe("the marks in the help", () => {
  it.each(["Moving", "Retrying", "Error", "Warning", "Asynchronous", "Awaited"])(
    "name %s, with a sentence behind it",
    async (mark) => {
      await openHelp();

      const row = await screen.findByRole("button", { name: mark });
      await userEvent.click(row);

      expect(row).toHaveAttribute("aria-expanded", "true");
      expect(row.parentElement?.querySelector("p")?.textContent).toMatch(/\w+\./);
    },
  );

  it("name what fails twice, once for a node and once for an edge", async () => {
    await openHelp();

    expect(await screen.findAllByRole("button", { name: "Failing" })).toHaveLength(2);
  });

  it("show the shortcuts as soon as an arrow key reaches their tab", async () => {
    await openHelp();

    (await screen.findByRole("tab", { name: "Marks" })).focus();
    await userEvent.keyboard("{ArrowRight}");

    expect(await screen.findByText("Add a component")).toBeVisible();
  });
});

describe("the foot of Help", () => {
  it("links to the method, its error table and the source, under either tab", async () => {
    await openHelp();
    const names = ["How the figures are worked out", "How far off they can be", "Source code"];

    names.forEach((name) => {
      expect(screen.getByRole("link", { name })).toBeVisible();
    });
    await userEvent.click(screen.getByRole("tab", { name: "Shortcuts" }));
    names.forEach((name) => {
      expect(screen.getByRole("link", { name })).toBeVisible();
    });
  });
});
