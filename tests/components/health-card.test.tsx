import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  CompactHealthCard,
  HealthCard,
  type HealthCellWords,
} from "@/components/canvas/inspector/health-card";
import { TEXT_TONE } from "@/shared/lib/colours";

/**
 * The health card as a component (ADR-053): three rows of one line, each a button named with its
 * full words, and a compact form where the status is its icon.
 */

const CELLS: HealthCellWords[] = [
  {
    kind: "now",
    label: "Healthy",
    status: "healthy",
    tone: "status-idle",
    figure: "22%",
    compactFigure: "22%",
    caption: "utilisation",
    name: "Healthy, 22% utilisation",
    heading: "Healthy",
  },
  {
    kind: "headroom",
    label: "Headroom",
    tone: "status-shedding",
    figure: "4.25×",
    compactFigure: "4.25×",
    caption: "shed threshold",
    name: "Headroom 4.25×, shed threshold",
    heading: "Headroom 4.25×",
  },
  {
    kind: "dies",
    label: "If this dies",
    tone: "status-saturated",
    figure: "3",
    compactFigure: "3",
    caption: "nodes go down with it",
    name: "If this dies, 3 nodes go down with it",
    heading: "If this dies, 3 nodes go down",
    announcement: "If this dies, 3 nodes go down with it",
  },
];

const SHEDDING_NOW: HealthCellWords = {
  kind: "now",
  label: "Shedding",
  status: "shedding",
  tone: "status-shedding",
  figure: "93%",
  compactFigure: "93%",
  caption: "utilisation",
  name: "Shedding, 93% utilisation",
  heading: "Shedding",
};

const WITH_SHEDDING: HealthCellWords[] = [SHEDDING_NOW, ...CELLS.slice(1)];

const iconOf = (cell: HTMLElement): SVGElement => {
  const icon = cell.querySelector("svg");
  if (!icon) throw new Error("the cell should have an icon");
  return icon;
};

describe("the full card", () => {
  it("names each cell with its full words", () => {
    render(<HealthCard cells={CELLS} />);

    expect(screen.getAllByRole("button").map((cell) => cell.getAttribute("aria-label"))).toEqual([
      "Healthy, 22% utilisation",
      "Headroom 4.25×, shed threshold",
      "If this dies, 3 nodes go down with it",
    ]);
  });

  it("shows the label, the figure and the caption of each cell", () => {
    render(<HealthCard cells={CELLS} />);
    const headroom = within(screen.getByRole("button", { name: /^Headroom/ }));

    expect(headroom.getByText("Headroom")).toBeInTheDocument();
    expect(headroom.getByText("4.25×")).toBeInTheDocument();
    expect(headroom.getByText("shed threshold")).toBeInTheDocument();
  });

  it("is three rows one line high, so the card is one height in every state", () => {
    render(<HealthCard cells={CELLS.map((cell) => ({ ...cell, caption: undefined }))} />);

    screen.getAllByRole("button").forEach((cell) => {
      expect(cell.parentElement).toHaveClass("h-8");
    });
  });

  it("wears the board's badge for a status, in the tone of the status", () => {
    render(<HealthCard cells={WITH_SHEDDING} />);
    const icon = iconOf(screen.getByRole("button", { name: /^Shedding/ }));

    expect(icon).toHaveClass("lucide-ban", TEXT_TONE["status-shedding"]);
  });

  it("keeps the neutral Activity icon for a healthy node, which has no badge", () => {
    render(<HealthCard cells={CELLS} />);
    const icon = iconOf(screen.getByRole("button", { name: /^Healthy/ }));

    expect(icon).toHaveClass("lucide-activity", "text-muted-foreground");
  });

  it("never colours the status word", () => {
    render(<HealthCard cells={WITH_SHEDDING} />);

    expect(screen.getByText("Shedding")).toHaveClass("text-foreground");
    expect(screen.getByText("Shedding")).not.toHaveClass(TEXT_TONE["status-shedding"]);
  });

  it("gives a figure in words the room of the caption", () => {
    const words: HealthCellWords = {
      kind: "dies",
      label: "If this dies",
      tone: "status-idle",
      compactFigure: "—",
      name: "If this dies, nothing else goes down",
      heading: "Nothing else goes down",
      figure: "Nothing else goes down",
      isFigureWide: true,
      caption: undefined,
    };
    render(<HealthCard cells={[...CELLS.slice(0, 2), words]} />);

    expect(screen.getByText("Nothing else goes down")).toHaveClass("col-span-3");
  });

  it("puts the info mark in the first cell, outside its button", () => {
    render(<HealthCard cells={CELLS} info={<span>info mark</span>} />);
    const mark = screen.getByText("info mark");

    expect(mark.closest("button")).toBeNull();
    expect(mark.closest("[data-slot=health-card] > *")).toBe(
      screen.getAllByRole("button")[0]?.parentElement,
    );
  });

  it("puts a cause under the status, before the next row, and outside its button", () => {
    const [now, ...others] = WITH_SHEDDING;
    if (!now) throw new Error("the card should have a Now cell");
    render(
      <HealthCard cells={[{ ...now, cause: <span>one hot shard is full</span> }, ...others]} />,
    );
    const cause = screen.getByText("one hot shard is full");

    expect(cause.closest("button")).toBeNull();
    expect([...(cause.closest("[data-slot=health-card]")?.children ?? [])]).toEqual([
      screen.getByRole("button", { name: /^Shedding/ }).parentElement,
      cause.closest("[data-slot=health-cause]"),
      screen.getByRole("button", { name: /^Headroom/ }).parentElement,
      screen.getByRole("button", { name: /^If this dies/ }).parentElement,
    ]);
  });

  it("wears the board's mark for errors when requests fail behind a quiet status", () => {
    const failing = { ...CELLS[0], isFailing: true, tone: "status-saturated" } as HealthCellWords;
    render(<HealthCard cells={[failing, ...CELLS.slice(1)]} />);

    expect(iconOf(screen.getByRole("button", { name: /^Healthy/ }))).toHaveClass(
      "lucide-x",
      TEXT_TONE["status-saturated"],
    );
  });

  it("announces a cell's words to a screen reader", () => {
    render(<HealthCard cells={CELLS} />);

    expect(screen.getAllByRole("status").map((region) => region.textContent)).toContain(
      "If this dies, 3 nodes go down with it",
    );
  });
});

describe("the compact card", () => {
  it("shows the status as its icon, with no word", () => {
    render(<CompactHealthCard cells={WITH_SHEDDING} />);
    const now = screen.getByRole("button", { name: "Shedding, 93% utilisation" });

    expect(now).toHaveTextContent(/^93%$/);
    expect(iconOf(now)).toHaveClass("lucide-ban", TEXT_TONE["status-shedding"]);
  });

  it("keeps the full words as each cell's name", () => {
    render(<CompactHealthCard cells={CELLS} />);

    expect(
      screen.getByRole("button", { name: "If this dies, 3 nodes go down with it" }),
    ).toHaveTextContent("3");
  });
});
