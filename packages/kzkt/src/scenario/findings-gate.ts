import type { Design } from "kzkt/design/design";

/**
 * Whether this design's findings are withheld from every surface that shows them.
 */
export function shouldWithholdFindings(
  design: Pick<Design, "scenarioId">,
  isRevealed: boolean,
): boolean {
  return design.scenarioId !== undefined && !isRevealed;
}
