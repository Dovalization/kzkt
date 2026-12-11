import { SCENARIO_ENTRY_NODE_ID } from "kzkt/scenario/scenario";
import { createDefaultWorkload, type WorkloadInput } from "kzkt/simulation/workload";
import { z } from "zod";

import type { Design } from "./design";
import type { Scenario } from "kzkt/scenario/scenario";

export { SCENARIO_ENTRY_NODE_ID };

/**
 * A new design, seeded with a single `client` node.
 *
 * `traffic.client` is the id declared inside `registry/components/client.yaml`
 * — the id, not the filename, and the two differ. A wrong one here reads as a
 * node with no capacity rather than as an error, which is what
 * `assertDesignIntegrity` (`integrity.ts`) exists to catch.
 *
 * `idFactory` is a parameter rather than a `crypto.randomUUID()` call in here,
 * because invariant 1 forbids unseeded randomness in this context.
 */
export function createSeedDesign(idFactory: () => string, title = "Untitled design"): Design {
  return {
    schema: "sdc/design@1",
    title,
    nodes: [
      {
        id: idFactory(),
        component: "traffic.client",
        replicas: 1,
        // `params` stays absent rather than `{}`: absence means "use the
        // registry default", and `{}` is the first step toward a dense design.
      },
    ],
    edges: [],
  };
}

/**
 * The lone entry node, for a scenario that states a problem and no system. Its
 * id is FIXED where `createSeedDesign`'s is minted, because a `Scenario`'s
 * `workload.segments[].source` is written ahead of any design answering it.
 */
const buildLoneEntryNode = (): Design["nodes"] => [
  { id: SCENARIO_ENTRY_NODE_ID, component: "traffic.client", replicas: 1 },
];

/**
 * A new design seeded from a `Scenario` rather than from nothing. Deliberately
 * a second function rather than `createSeedDesign` with a flag —
 * Phase 4 has why.
 *
 * A scenario may ship a `starter`, and then the board opens on a system that
 * already exists and already misbehaves; without one, on the entry node alone.
 * `layout` rides along when the starter states it, and unpositioned nodes fall
 * back to a row.
 *
 * No `idFactory`, unlike `createSeedDesign` — every id in here is fixed. The
 * starter's node ids come from the scenario's own YAML and the lone entry
 * node's is `SCENARIO_ENTRY_NODE_ID`; the document's own id went with Phase 19.
 * So this function is a pure projection of the scenario, and two calls on one
 * scenario produce the same design, which is what makes it a seed.
 */
export function createScenarioSeedDesign(scenario: Scenario): Design {
  return { ...createStarterDesign(scenario), scenarioId: scenario.id };
}

/**
 * A scenario's starter as a plain design: no `scenarioId`, so nothing grades it
 * and its findings are not withheld.
 */
export function createStarterDesign(scenario: Scenario): Design {
  const { starter } = scenario;

  return {
    schema: "sdc/design@1",
    title: scenario.title,
    nodes: starter ? starter.nodes : buildLoneEntryNode(),
    edges: starter?.edges ?? [],
    ...(starter?.groups ? { groups: starter.groups } : {}),
    ...(starter?.layout ? { layout: starter.layout } : {}),
    ...(starter?.routes ? { routes: starter.routes } : {}),
  };
}

/**
 * What the setup dialog decides before a design exists.
 *
 * Only two, and both are things a person already knows when they start: what
 * this is called, and roughly how much traffic it takes. Everything else about
 * a design is discovered by building it -- which is the product's premise, and
 * the reason this is not a wizard.
 *
 * Traffic is here even though the workload is not part of the `Design`
 * (invariant 4). It is a pinned INPUT to `solve()`, stored beside the document,
 * and a design opened at somebody else's default rate reads as wrong before
 * anyone has touched it.
 *
 * Here rather than beside the Server Action that parses it, because a
 * `"use server"` module may only export async functions -- a schema declared in
 * there is a schema no test can import, which is how a boundary check ends up
 * restated in a test that then guards nothing.
 */
export const NewDesign = z.object({
  title: z.string().trim().min(1).max(120),
  // No `.finite()`: Zod 4's `z.number()` already rejects NaN and Infinity, so
  // it would be a constraint that never fires. The ceiling is not doing that
  // job either -- it is there for the large FINITE number a bare `z.number()`
  // happily takes, which is the one a fat finger actually produces.
  rps: z.number().min(1).max(10_000_000),
});
export type NewDesign = z.infer<typeof NewDesign>;

export interface DesignAndWorkload {
  design: Design;
  workload: WorkloadInput;
}

/**
 * The document AND the workload a new design starts as.
 *
 * Both, because a design stored with a null workload is not a complete row: the
 * canvas would synthesise the same one on open, and only one of those two is
 * something another client can read back.
 */
export const buildNewDesignFrom = (
  request: NewDesign,
  idFactory: () => string,
): DesignAndWorkload => {
  const design = createSeedDesign(idFactory, request.title.trim());

  return {
    design,
    workload: { ...createDefaultWorkload(design.nodes[0]?.id ?? ""), rps: request.rps },
  };
};
