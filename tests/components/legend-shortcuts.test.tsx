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
});
