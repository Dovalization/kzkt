"use client";

import { formatRps } from "kzkt/simulation/figure-format";

import { Noted } from "@/components/ui/noted";

import { sumEntryRps } from "./entry-rps";
import { useInteraction } from "./interaction-provider";
import { useSolveInput } from "./solution-provider";

const NOTE = "The multiple of the base rate, and the rps that enters the design at it.";

/**
 * The factor and the rate that enters at it, as the slider shows them. The rate comes from the
 * workload and the factor, not from the last solve, so that both figures change in one frame.
 */
export const useTrafficReading = (): { factorText: string; rateText: string } => {
  const trafficFactor = useInteraction((state) => state.trafficFactor);
  const { workload } = useSolveInput();
  return {
    factorText: `${trafficFactor.toFixed(2)}×`,
    rateText: formatRps(sumEntryRps(workload, trafficFactor)),
  };
};

/**
 * The factor and the rate that enters at it, beside the slider. Its width holds the widest
 * values, so a run moves nothing.
 */
export function TrafficReadout() {
  const { factorText, rateText } = useTrafficReading();

  return (
    <Noted note={NOTE} className="flex h-8 w-18 flex-col items-end justify-center">
      <span
        data-figure="factor"
        className="w-full text-right font-mono text-sm leading-4.25 text-foreground"
      >
        {factorText}
      </span>
      <span
        data-figure="rate"
        className="w-full text-right text-xs leading-3.75 text-muted-foreground"
      >
        <span className="font-mono">{rateText}</span> rps
      </span>
    </Noted>
  );
}
