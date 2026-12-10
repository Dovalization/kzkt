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
  drawRandom: () => number;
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
  drawRandom,
  newId,
}: StartingDesignInput): StartingDesign => {
  if (starter === undefined) {
    const name = drawDesignName(drawRandom, isTaken);
    const design = createSeedDesign(newId, titleFromName(name));
    return { name, design, workload: createDefaultWorkload(design.nodes[0]?.id ?? "any") };
  }

  const { name, title } = buildNameFromTitle(starter.title, isTaken);
  return { name, design: { ...createStarterDesign(starter), title }, workload: starter.workload };
};

/** The slug of a title, numbered on a clash, and the title numbered the same way. */
const buildNameFromTitle = (
  title: string,
  isTaken: (name: string) => boolean,
): { name: string; title: string } => {
  const slug = toFileName(title);
  const name = freeName(slug, isTaken);
  const number = name.slice(slug.length + 1);
  return { name, title: number === "" ? title : `${title} ${number}` };
};

interface ImportedDesignInput {
  design: Design;
  /** A design file brings its own title. Manifests and traces bring a generic one. */
  hasOwnTitle: boolean;
  isTaken: (name: string) => boolean;
  drawRandom: () => number;
}

/** A name for an imported design, and its design titled to match. */
export const buildImportedDesign = ({
  design,
  hasOwnTitle,
  isTaken,
  drawRandom,
}: ImportedDesignInput): { name: string; design: Design } => {
  const ownTitle = design.title.trim();
  if (hasOwnTitle && ownTitle !== "") {
    const { name, title } = buildNameFromTitle(ownTitle, isTaken);
    return { name, design: { ...design, title } };
  }

  const name = drawDesignName(drawRandom, isTaken);
  return { name, design: { ...design, title: titleFromName(name) } };
};
