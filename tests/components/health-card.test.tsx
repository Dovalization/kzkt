import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  CompactHealthCard,
  HealthCard,
  type HealthCellWords,
} from "@/components/canvas/inspector/health-card";

/**
 * The health card as a component (ADR-052): three cells, each a button named with its full words,
 * a caption row of fixed height, and a compact form with the status word in the first cell only.
 */

const CELLS: HealthCellWords[] = [
  {
    kind: "now",
    label: "Healthy",
    tone: "status-idle",
    figure: "22%",
    compactFigure: "22%",
    caption: "utilisation",
    name: "Healthy, 22% utilisation",
  },
  {
    kind: "headroom",
    label: "Headroom",
    tone: "status-shedding",
    figure: "4.25×",
    compactFigure: "4.25×",
    caption: "then starts shedding",
    name: "Headroom 4.25×, then starts shedding",
  },
  {
    kind: "dies",
    label: "If this dies",
    tone: "status-saturated",
    figure: "3",
    compactFigure: "3",
    caption: "go down with it",
    name: "If this dies, takes 3 with it",
    announcement: "If this dies, takes 3 with it",
  },
];

describe("the full card", () => {
  it("names each cell with its full words", () => {
    render(<HealthCard cells={CELLS} />);

    expect(screen.getAllByRole("button").map((cell) => cell.getAttribute("aria-label"))).toEqual([
      "Healthy, 22% utilisation",
      "Headroom 4.25×, then starts shedding",
      "If this dies, takes 3 with it",
    ]);
  });

  it("shows the label, the figure and the caption of each cell", () => {
    render(<HealthCard cells={CELLS} />);
    const headroom = within(screen.getByRole("button", { name: /^Headroom/ }));

    expect(headroom.getByText("Headroom")).toBeInTheDocument();
    expect(headroom.getByText("4.25×")).toBeInTheDocument();
    expect(headroom.getByText("then starts shedding")).toBeInTheDocument();
  });

  it("keeps two lines for every caption, so the card is one height in every state", () => {
    render(<HealthCard cells={CELLS.map((cell) => ({ ...cell, caption: undefined }))} />);

    screen.getAllByRole("button").forEach((cell) => {
      expect(cell.querySelector(".h-15")).not.toBeNull();
    });
  });

  it("puts the info mark in the first cell, outside its button", () => {
    render(<HealthCard cells={CELLS} info={<span>info mark</span>} />);
    const mark = screen.getByText("info mark");

    expect(mark.closest("button")).toBeNull();
    expect(mark.closest("[data-slot=health-card] > *")).toBe(
      screen.getAllByRole("button")[0]?.parentElement,
    );
  });

  it("announces a cell's words to a screen reader", () => {
    render(<HealthCard cells={CELLS} />);

    expect(screen.getAllByRole("status").map((region) => region.textContent)).toContain(
      "If this dies, takes 3 with it",
    );
  });
});

describe("the compact card", () => {
  it("shows the status word in the first cell only", () => {
    render(<CompactHealthCard cells={CELLS} />);

    expect(screen.getByText("Healthy")).toBeInTheDocument();
    expect(screen.queryByText("Headroom")).toBeNull();
    expect(screen.queryByText("If this dies")).toBeNull();
  });

  it("keeps the full words as each cell's name", () => {
    render(<CompactHealthCard cells={CELLS} />);

    expect(screen.getByRole("button", { name: "If this dies, takes 3 with it" })).toHaveTextContent(
      "3",
    );
  });
});
