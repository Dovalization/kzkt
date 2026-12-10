import { createSeedDesign, createStarterDesign } from "kzkt/design/new-design";
import { createDefaultWorkload } from "kzkt/simulation/workload";

import { drawDesignName, freeName, titleFromName } from "@/design/design-name";
import { toFileName } from "@/git-provider/design-path";

import type { Design } from "kzkt/design/design";
import type { Scenario } from "kzkt/scenario/scenario";
import type { WorkloadInput } from "kzkt/simulation/workload";

export interface StartingDesign {
  name: string;
  design: Design;
  workload: WorkloadInput;
}

interface StartingDesignInput {
  /** Absent for a blank design. */
  starter: Scenario | undefined;
  isTaken: (name: string) => boolean;
  random: () => number;
  newId: () => string;
}

/**
 * What `/designs/new` makes. A blank design gets a drawn name and the title of that name. A design
 * from a starter keeps the starter's title, is named by its slug, and takes a number on a clash.
 * It has no `scenarioId`, so its findings show.
 */
export const startingDesign = ({
  starter,
  isTaken,
  random,
  newId,
}: StartingDesignInput): StartingDesign => {
  if (starter === undefined) {
    const name = drawDesignName(random, isTaken);
    const design = createSeedDesign(newId, titleFromName(name));
    return { name, design, workload: createDefaultWorkload(design.nodes[0]?.id ?? "any") };
  }

  const slug = toFileName(starter.title);
  const name = freeName(slug, isTaken);
  const number = name.slice(slug.length + 1);
  const title = number === "" ? starter.title : `${starter.title} ${number}`;
  return { name, design: { ...createStarterDesign(starter), title }, workload: starter.workload };
};
