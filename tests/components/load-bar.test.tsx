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

    expect(fill).toHaveClass("bg-(--canvas-gauge)/55");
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
