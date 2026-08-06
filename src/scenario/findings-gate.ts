import type { Design } from "@/design/design";

/**
 * Whether this design's findings are withheld from every surface that shows them.
 *
 * The mechanic Phase 4.5 exists for, and it is a split rather than a blackout:
 * **SLOs say WHETHER you are failing, findings say WHY.** The quest log keeps
 * grading live, the node faces keep their utilisation and their status words,
 * and the header keeps the p99. You can see the store is at 320%; you are not
 * told that a rule calls it a hot partition. Finding that out is the exercise.
 *
 * Every scenario withholds, and practice is not a mode you choose — decided at
 * the phase gate, one route and one behaviour. The cost is accepted and worth
 * writing down: there is no way to open a scenario and simply read how
 * something is modelled. The draft is where you do that.
 *
 * A function rather than an expression inlined into `FindingsProvider`, for two
 * reasons that both outlast this step. It is a policy decision and not a
 * rendering one, so it should be legible without reading a component; and it is
 * the one piece of the gate that can be tested at all today, since nothing in
 * this repo renders a React tree under test.
 *
 * Step 1 relaxes it rather than replaces it: an attempt that has been submitted
 * shows everything it withheld, which is one more clause here and no change to
 * any of the four surfaces downstream.
 */
export function shouldWithholdFindings(design: Pick<Design, "scenarioId">): boolean {
  return design.scenarioId !== undefined;
}
