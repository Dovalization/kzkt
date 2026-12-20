import { buildSeedDesign, buildStarterDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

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
 * What `/designs/new` makes. Every new design gets a drawn name and the title of that name, a blank
 * one and one from a starter alike. A design from a starter keeps the starter's title as its
 * description, and has no `scenarioId`, so its findings show.
 */
export const startingDesign = ({
  starter,
  isTaken,
  drawRandom,
  newId,
}: StartingDesignInput): StartingDesign => {
  const name = drawDesignName(drawRandom, isTaken);
  const title = titleFromName(name);

  if (starter === undefined) {
    const design = buildSeedDesign(newId, title);
    return { name, design, workload: buildDefaultWorkload(design.nodes[0]?.id ?? "any") };
  }

  const design = { ...buildStarterDesign(starter), title, meta: { description: starter.title } };
  return { name, design, workload: starter.workload };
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
