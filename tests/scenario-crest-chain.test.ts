import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { buildCrestChain } from "@/components/menu/scenario-crest-chain";

const components = buildComponentRegistry();
const scenarios = [...buildScenarioRegistry().values()];

describe("buildCrestChain", () => {
  it("gives one crest per starter node, in the order the starter lists them", () => {
    scenarios.forEach((scenario) => {
      if (scenario.starter === undefined) return;

      const { crests, isEntryOnly } = buildCrestChain(scenario, components);

      expect(isEntryOnly).toBe(false);
      expect(crests.map((crest) => crest.nodeId)).toEqual(
        scenario.starter.nodes.map((node) => node.id),
      );
    });
  });

  it("takes the category and the title from the component of the node", () => {
    const [first] = scenarios.filter((scenario) => scenario.starter !== undefined);
    const firstNode = first?.starter?.nodes[0];
    const component = components.get(firstNode?.componentId ?? "");
    if (!first || !component) throw new Error("the corpus has a scenario with a starter");

    const [crest] = buildCrestChain(first, components).crests;

    expect(crest?.category).toBe(component.category);
    expect(crest?.componentTitle).toBe(component.title);
  });

  it("gives a scenario with no starter the client alone", () => {
    const withoutStarter = scenarios.find((scenario) => scenario.starter === undefined);
    if (!withoutStarter) throw new Error("the corpus has a scenario with no starter");

    const { crests, isEntryOnly } = buildCrestChain(withoutStarter, components);

    expect(isEntryOnly).toBe(true);
    expect(crests).toHaveLength(1);
    expect(crests[0]?.componentTitle).toBe(components.get("client")?.title);
  });

  it("leaves out a node whose component is not in the registry", () => {
    const [scenario] = scenarios.filter((each) => each.starter !== undefined);
    if (!scenario) throw new Error("the corpus has a scenario with a starter");

    const { crests } = buildCrestChain(scenario, new Map());

    expect(crests).toEqual([]);
  });
});
