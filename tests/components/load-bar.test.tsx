import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LoadBar } from "@/components/ui/load-bar";

import type { NodeStatus } from "kzkt/primitives";

const drawBar = (status: NodeStatus, utilisation: number, shedAbove?: number) => {
  const { container } = render(
    <LoadBar
      reading="3.0k / 12k rps"
      utilisation={utilisation}
      status={status}
      shedAbove={shedAbove}
    />,
  );
  return {
    fill: container.querySelector<HTMLElement>('[data-slot="load-bar-fill"]'),
    tick: container.querySelector<HTMLElement>('[data-slot="load-bar-tick"]'),
  };
};

describe("the load bar", () => {
  it("shows the reading of the meter", () => {
    drawBar("healthy", 0.25);

    expect(screen.getByText("3.0k / 12k rps")).toBeInTheDocument();
  });

  it.each(["shedding", "saturated"] as const)("takes the colour of %s", (status) => {
    const { fill } = drawBar(status, 0.97);

    expect(fill).toHaveClass(`bg-status-${status}/55`);
  });

  it("keeps the meter's colour for a status that the fill does not show", () => {
    const { fill } = drawBar("queueing", 0.25);

    expect(fill).toHaveClass("bg-(--canvas-gauge)/45");
  });

  it("is full, and no more, past the capacity", () => {
    const { fill } = drawBar("saturated", 3.2);

    expect(fill?.style.width).toBe("100%");
  });

  it("marks the shed threshold where the component has one", () => {
    const { tick } = drawBar("healthy", 0.25, 0.95);

    expect(tick?.style.left).toBe("95%");
  });

  it("marks nothing where the component has no shed threshold", () => {
    const { tick } = drawBar("healthy", 0.25);

    expect(tick).toBeNull();
  });
});

const drawCarried = (readRps: number, writeRps: number) => {
  const { container } = render(<LoadBar readRps={readRps} writeRps={writeRps} />);
  return {
    parts: [...container.querySelectorAll<HTMLElement>('[data-slot="load-bar-part"]')],
    labels: container.querySelector<HTMLElement>('[data-slot="load-bar-labels"]'),
  };
};

describe("the bar of what an edge carries", () => {
  it("says the reads and the writes in words", () => {
    drawCarried(9100, 480);

    expect(screen.getByRole("img", { name: "Reads 9.1k rps, writes 480 rps" })).toBeInTheDocument();
  });

  it("gives each kind the width of its share", () => {
    const { parts } = drawCarried(750, 250);

    expect(parts.map((part) => [part.dataset.kind, part.style.width])).toEqual([
      ["read", "75%"],
      ["write", "25%"],
    ]);
  });

  it("names two kinds at the two ends", () => {
    const { labels } = drawCarried(9100, 480);

    expect(labels).toHaveClass("justify-between");
    expect(labels).toHaveTextContent("9.1k reads480 writes");
  });

  it("names one kind in the centre, and gives the other no part", () => {
    const { parts, labels } = drawCarried(0, 684);

    expect(parts.map((part) => part.dataset.kind)).toEqual(["write"]);
    expect(labels).toHaveClass("justify-center");
    expect(screen.getByRole("img", { name: "Writes 684 rps" })).toBeInTheDocument();
  });
});
