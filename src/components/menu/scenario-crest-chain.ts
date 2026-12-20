import { buildSeedDesign } from "kzkt/design/new-design";

import { typeIconName } from "@/shared/lib/component-icons";

import type { TypeIconName } from "@/shared/lib/component-icons";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Scenario } from "kzkt/scenario/scenario";

export interface Crest {
  nodeId: string;
  componentTitle: string;
  category: ComponentDefinition["category"];
  iconName: TypeIconName;
}

export interface CrestChain {
  crests: Crest[];
  /** True when the scenario has no starter, so the board opens on the entry node alone. */
  isEntryOnly: boolean;
}

/**
 * The nodes a scenario opens with, one crest each, in the order its starter lists them. A
 * scenario with no starter opens on the entry node alone, so its chain is that one crest.
 */
export const buildCrestChain = (
  scenario: Scenario,
  components: ReadonlyMap<string, ComponentDefinition>,
): CrestChain => {
  const isEntryOnly = scenario.starter === undefined;
  const nodes = scenario.starter?.nodes ?? buildSeedDesign(() => "entry", "").nodes;

  const crests = nodes.flatMap((node): Crest[] => {
    const component = components.get(node.componentId);
    if (component === undefined) return [];

    return [
      {
        nodeId: node.id,
        componentTitle: component.title,
        category: component.category,
        iconName: typeIconName(component),
      },
    ];
  });

  return { crests, isEntryOnly };
};
