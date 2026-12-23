import { components } from "@/components/canvas/registry";
import { NodeIcon, TYPE_ICON } from "@/components/ui/icons";
import { CATEGORY_BACKGROUND } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { buildCrestChain } from "./scenario-crest-chain";

import type { Scenario } from "kzkt/scenario/scenario";

interface ScenarioCrestsProps {
  scenario: Scenario;
}

/**
 * The system a scenario opens with, as the marks its cards wear on the board: a disc in the
 * colour of the category and the mark of the type, one for each node, in the starter's order.
 * Under it, how many nodes there are, or for a scenario with no starter what it opens with.
 *
 * The discs are the picture and the sentence is the text, so a screen reader gets the names of
 * the components and skips the discs.
 */
export function ScenarioCrests({ scenario }: ScenarioCrestsProps) {
  const { crests, isEntryOnly } = buildCrestChain(scenario, components);
  const names = crests.map((crest) => crest.componentTitle).join(", ");
  const caption = isEntryOnly
    ? "Starts with only the client: you build the rest."
    : `${String(crests.length)} nodes`;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="sr-only">Starts with {names}.</span>
      <ul aria-hidden className="flex items-center">
        {crests.map((crest, index) => {
          const Icon = TYPE_ICON[crest.iconName];

          return (
            <li key={crest.nodeId} className="flex items-center">
              {index > 0 && <span className="h-px w-2 bg-muted-foreground-subtle/60" />}
              <span
                title={crest.componentTitle}
                className={cn(
                  "flex size-6 items-center justify-center rounded-full text-background",
                  CATEGORY_BACKGROUND[crest.category],
                )}
              >
                <Icon className="size-3.5" />
              </span>
            </li>
          );
        })}
      </ul>
      <span aria-hidden className="flex items-center gap-1 text-xs text-muted-foreground-subtle">
        {!isEntryOnly && <NodeIcon className="size-3 shrink-0" />}
        {caption}
      </span>
    </div>
  );
}
