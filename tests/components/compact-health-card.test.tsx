import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CompactHealthCard, type HealthCellWords } from "@/components/canvas/inspector/health-card";
import { TEXT_TONE } from "@/shared/lib/colours";

/** The card in the compact header: an icon and a figure in each cell, named with its full words. */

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

describe("the compact card", () => {
  it("shows the status as the board's badge, in the tone of the status, with no word", () => {
    render(<CompactHealthCard cells={WITH_SHEDDING} />);
    const now = screen.getByRole("button", { name: "Shedding, 93% utilisation" });

    expect(now).toHaveTextContent(/^93%$/);
    expect(iconOf(now)).toHaveClass("lucide-ban", TEXT_TONE["status-shedding"]);
  });

  it("keeps the neutral Activity icon for a healthy node, which has no badge", () => {
    render(<CompactHealthCard cells={CELLS} />);

    expect(iconOf(screen.getByRole("button", { name: /^Healthy/ }))).toHaveClass(
      "lucide-activity",
      "text-muted-foreground",
    );
  });

  it("wears the board's mark for errors when requests fail behind a quiet status", () => {
    const failing = { ...CELLS[0], isFailing: true, tone: "status-saturated" } as HealthCellWords;
    render(<CompactHealthCard cells={[failing, ...CELLS.slice(1)]} />);

    expect(iconOf(screen.getByRole("button", { name: /^Healthy/ }))).toHaveClass(
      "lucide-x",
      TEXT_TONE["status-saturated"],
    );
  });

  it("keeps the full words as each cell's name", () => {
    render(<CompactHealthCard cells={CELLS} />);

    expect(
      screen.getByRole("button", { name: "If this dies, 3 nodes go down with it" }),
    ).toHaveTextContent("3");
  });
});
