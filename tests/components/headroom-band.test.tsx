import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { HeadroomPins } from "@/components/canvas/headroom-pins";

import { FIXTURE_SCENARIO } from "./scenario-fixture";

import type { BreakingPoint } from "kzkt/simulation/traffic-sweep";

/** The track while a ladder runs: the band of what is still open, after a delay, and no pin. */

const TRACK_MAX = 16;
const BAND_DELAY_MS = 150;

const pointAt = (nodeId: string, atTrafficFactor: number): BreakingPoint => ({
  nodeId,
  atTrafficFactor,
  status: "saturated",
  utilisation: 1,
  offeredRps: 100,
});

interface TrackProps {
  points: BreakingPoint[];
  isAnswered: boolean;
  band: { lowerFactor: number; upperFactor: number } | undefined;
}

const buildTrack = (props: TrackProps) => (
  <CanvasProviders scene={FIXTURE_SCENARIO}>
    <div className="relative">
      <HeadroomPins {...props} recoversUpTo={undefined} max={TRACK_MAX} />
    </div>
  </CanvasProviders>
);

const mountTrack = (props: TrackProps) => {
  const { rerender } = render(buildTrack(props));
  return {
    rerenderTrack: (next: TrackProps) => {
      rerender(buildTrack(next));
    },
  };
};

const band = () => document.querySelector("[data-slot=headroom-band]");

describe("the band on the track while a ladder runs", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("covers what the finished solves leave open, and shows after the delay", () => {
    mountTrack({
      points: [],
      isAnswered: false,
      band: { lowerFactor: 4, upperFactor: 6 },
    });

    act(() => {
      vi.advanceTimersByTime(BAND_DELAY_MS - 1);
    });
    expect(band()).toHaveClass("invisible");

    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(band()).not.toHaveClass("invisible");
    expect(band()).toHaveStyle({ left: "25%", width: "12.5%" });
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("is not there when the ladder is settled", () => {
    mountTrack({ points: [], isAnswered: true, band: undefined });

    expect(band()).not.toBeInTheDocument();
  });
});

describe("the pin that lands when a ladder ends", () => {
  const settledPoints = [pointAt("db", 4.25), pointAt("api", 9)];

  it("brightens for the nearest run when a run ends while the track is on screen", () => {
    const { rerenderTrack } = mountTrack({ points: [], isAnswered: false, band: undefined });

    rerenderTrack({ points: settledPoints, isAnswered: true, band: undefined });

    expect(document.querySelectorAll(".headroom-pin-landing")).toHaveLength(1);
    const nearestPin = screen.getByRole("button", { name: /^4\.25×/ });
    expect(nearestPin.querySelector(".headroom-pin-landing")).not.toBeNull();
  });

  it("does not brighten when the track opens on an answer", () => {
    mountTrack({ points: settledPoints, isAnswered: true, band: undefined });

    expect(document.querySelectorAll(".headroom-pin-landing")).toHaveLength(0);
  });
});
