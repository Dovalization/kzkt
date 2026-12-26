import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LandingTrafficBar } from "@/components/landing/landing-traffic-bar";

/** The answer the page holds: the solve of 4.5 times today's traffic, which fails 11%. */
vi.mock("@/components/canvas/solution-provider", () => ({
  useSolveInput: () => ({ trafficFactor: 4.5 }),
  useSolution: () => ({ system: { errorRate: 0.11, totalRps: 5400 } }),
}));

describe("the traffic bar over the landing page's board", () => {
  it("shows the traffic of the solve whose failures it shows", () => {
    render(<LandingTrafficBar points={[]} railEnd={8} />);

    expect(screen.getByText("4.5×")).toBeTruthy();
    expect(screen.getByText("About 11% fail")).toBeTruthy();
  });
});
