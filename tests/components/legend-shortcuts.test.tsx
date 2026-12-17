import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { LegendPopover } from "@/components/canvas/legend-popover";

/**
 * A drag on open board draws a marquee, and the wheel pans. Neither was in the legend, so a
 * first user who dragged to pan got a rectangle and had nowhere to read why.
 */
describe("the shortcuts in the legend", () => {
  it("name the marquee and the pan, in the glossary's words", async () => {
    render(<LegendPopover />);
    await userEvent.click(screen.getByRole("button"));

    const marqueeRow = (await screen.findByText("Marquee select")).parentElement;
    const panRow = screen.getByText("Pan").parentElement;

    expect(marqueeRow).toHaveTextContent("Drag on open board");
    expect(panRow).toHaveTextContent("Wheel");
  });

  it("say which gesture zooms, in the same words as the pan", async () => {
    /*
     * The board reads Ctrl or Cmd with the wheel, and a pinch, as a zoom about the pointer. Ctrl or
     * Cmd with + or − zooms about the middle. The wheel alone pans. No row calls the wheel "Scroll".
     */
    render(<LegendPopover />);
    await userEvent.click(screen.getByRole("button"));

    const pointerRow = (await screen.findByText("Zoom at the pointer")).parentElement;
    const middleRow = screen.getByText("Zoom at the middle").parentElement;
    const trackpadRow = screen.getByText("Zoom on a trackpad").parentElement;

    expect(pointerRow).toHaveTextContent("CtrlWheel");
    expect(trackpadRow).toHaveTextContent("Pinch");
    expect(middleRow).toHaveTextContent("Ctrl+−");
    expect(screen.queryByText("Scroll")).not.toBeInTheDocument();
  });
});

/** The board draws these, and the legend is where a user looks to decode them (UI-33). */
describe("the marks in the legend", () => {
  it.each(["Failing", "Retrying", "Losing requests", "Finding", "Asynchronous", "Awaited"])(
    "name %s, with a sentence behind it",
    async (mark) => {
      render(<LegendPopover />);
      await userEvent.click(screen.getByRole("button"));

      const row = await screen.findByRole("button", { name: mark });
      await userEvent.click(row);

      expect(row).toHaveAttribute("aria-expanded", "true");
      expect(row.parentElement?.querySelector("p")?.textContent).toMatch(/\w+\./);
    },
  );
});
