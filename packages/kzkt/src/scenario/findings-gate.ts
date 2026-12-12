import type { Design } from "kzkt/design/design";

/**
 * Whether this design's findings are withheld from every surface that shows them.
 *
 * The mechanic Phase 4.5 exists for, and it is a split rather than a blackout:
 * **SLOs say WHETHER you are failing, findings say WHY.** The Objectives panel keeps
 * grading live, the node faces keep their utilisation and their status words,
 * and the header keeps the p99. You can see the store is at 320%; you are not
 * told that a rule calls it a hot partition. Finding that out is the exercise.
 *
 * Every scenario withholds, and practice is not a mode you choose — decided at
 * the phase gate, one route and one behaviour. The cost is accepted and worth
 * writing down: there is no way to open a scenario and simply read how
 * something is modelled. The draft is where you do that.
 *
 * A function rather than an expression inlined into `FindingsProvider`, because
 * it is a policy decision and not a rendering one — it should be legible without
 * reading a component. It predicted its own second clause, and this is it: one
 * more condition here, and not a line changed in any of the four surfaces
 * downstream.
 *
 * **Submitting reveals; it does not end the exercise.** You keep the findings
 * and keep working with them, which is the tool's ordinary behaviour and the
 * whole point of having earned them. Starting a fresh attempt closes the gate
 * again, so the next answer is yours rather than the last verdict's.
 *
 * `isRevealed` is session state and deliberately not persisted. Attempts ARE
 * persisted, so reloading keeps the record and the comparison while closing the
 * gate — the same call `ROADMAP.md` records for the history timeline, and for
 * the same reason: reopening a problem is starting work, not resuming a verdict.
 */
export function shouldWithholdFindings(
  design: Pick<Design, "scenarioId">,
  isRevealed: boolean,
): boolean {
  return design.scenarioId !== undefined && !isRevealed;
}
