import { toRequestClassEntryRates } from "kzkt/simulation/workload";

import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * The rate that enters the design at a traffic factor, from the workload and not from a solve, so
 * that every place that says it changes in one frame with the factor.
 */
export const sumEntryRps = (workload: WorkloadInput, trafficFactor: number): number =>
  toRequestClassEntryRates(workload, trafficFactor).reduce((total, entry) => total + entry.rps, 0);
