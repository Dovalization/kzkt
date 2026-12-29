import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FAILING_ERROR_SHARE } from "kzkt/simulation/node-status";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { TrafficControl } from "@/components/canvas/traffic-control";
import { toRailTone } from "@/components/canvas/traffic-range";
import { TrafficStrip } from "@/components/canvas/traffic-strip";
import { STATUS_COLOUR } from "@/shared/lib/colours";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "kzkt/design/design";

const buildScene = (replicas: number): CanvasScene => {
  const design: Design = {
    title: "Checkout",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "api", componentId: "app-server", replicas, label: "api" },
    ],
    edges: [
      { id: "entry", from: { nodeId: "client" }, to: { nodeId: "api" }, mode: "sync", fanout: 1 },
    ],
  };
  return {
    name: "design",
    design: { id: "design-id", design, workload: buildDefaultWorkload("client") },
  };
};

const openStrip = async (replicas: number) => {
  const user = userEvent.setup();
  const view = render(
    <CanvasProviders scene={buildScene(replicas)}>
      <TrafficControl />
      <TrafficStrip />
    </CanvasProviders>,
  );
  await user.click(screen.getByRole("button", { name: /^Traffic, / }));
  await screen.findByRole("region", { name: "Traffic" });
  return view;
};

/** The three parts of the rail round a break, in the order the rail draws them. */
const readPastBreak = (container: HTMLElement) => {
  const [holds, past, ahead] = container.querySelectorAll<HTMLElement>(
    "[style*='--rail-break'] > [aria-hidden] > span > span",
  );
  return { holds, past, ahead };
};

describe("the rail of the app's traffic slider", () => {
  it("is red past the first break where requests fail there", async () => {
    const { container } = await openStrip(1);

    fireEvent.change(screen.getByRole("slider", { name: "Traffic multiplier" }), {
      target: { value: "16" },
    });

    const { holds, past, ahead } = readPastBreak(container);
    expect(holds?.className).toContain("bg-primary");
    expect(past?.className).toContain("bg-status-saturated");
    expect(ahead?.className).toContain("bg-status-saturated");
  });

  it("is blue and grey only where nothing breaks up to the end", async () => {
    const { container } = await openStrip(1000);

    expect(readPastBreak(container).past).toBeUndefined();
    expect(container.querySelector(".bg-primary[style*='--rail-value']")).not.toBeNull();
  });
});

describe("the colour of the rail past a break", () => {
  it("is red where requests fail, at the share where a node's status says failing", () => {
    expect(toRailTone(FAILING_ERROR_SHARE)).toBe(STATUS_COLOUR.failing);
    expect(toRailTone(0.29)).toBe(STATUS_COLOUR.failing);
  });

  it("is orange where a part gives way but fewer requests fail, as past a saturated part at 0.06%", () => {
    expect(toRailTone(0.0006)).toBe(STATUS_COLOUR.shedding);
    expect(toRailTone(0)).toBe(STATUS_COLOUR.shedding);
  });
});
