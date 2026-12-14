import { Edge, EdgeRoute, Group, LayoutHint, NodeInstance } from "kzkt/design/design";
import { SchemaFileBase, Unit } from "kzkt/primitives";
import { WorkloadInput } from "kzkt/simulation/workload";
import { z } from "zod";

/**
 * The unit each metric has to be written in, which is what makes `objective.ts`
 * total: the solver reports `availability` and `errorRate` as shares, fractions
 * of one, and a threshold is only comparable if it is a share too. `errorRate: 1,
 * unit: percent` is the failure — it parses, and grades against a threshold a
 * hundred times too large.
 */
const OBJECTIVE_UNIT = {
  latencyP95Ms: "ms",
  latencyP99Ms: "ms",
  availability: "share",
  errorRate: "share",
  costUsdPerMonth: "usd-per-month",
} as const satisfies Record<string, Unit>;

/**
 * The id a scenario's entry node has, and the value a request class's `entryNodeId`
 * points at to reach it.
 *
 * Here rather than beside `buildScenarioStarterDesign` because it is this
 * context's word, not the factory's: a `RequestClass.entryNodeId` naming a node
 * no starter contains injects no traffic, and the solver reports a serene,
 * entirely wrong zero. The check that catches it is the `superRefine` below.
 */
export const SCENARIO_ENTRY_NODE_ID = "client";

export const Objective = z
  .object({
    metric: z.enum([
      "latencyP95Ms",
      "latencyP99Ms",
      "availability",
      "errorRate",
      "costUsdPerMonth",
    ]),
    comparison: z.enum(["<=", ">="]),
    threshold: z.number(),
    unit: Unit,
  })
  .superRefine((value, context) => {
    const expected = OBJECTIVE_UNIT[value.metric];
    if (value.unit === expected) return;

    context.addIssue({
      code: "custom",
      path: ["unit"],
      message: `An objective on \`${value.metric}\` is written in \`${expected}\`, not \`${value.unit}\`.`,
    });
  });
export type Objective = z.infer<typeof Objective>;

/**
 * The system as it already stands, for a scenario handing over something that
 * runs rather than an empty board.
 *
 * This is the framing the tool is for — a team looks at what they operate and
 * asks where it gives way — and it is also what makes a scenario's shape
 * authorable. Without one, every scenario opens identically and the only thing
 * distinguishing them is prose.
 *
 * `layout` is optional here for the same reason it is optional on `Design`:
 * invariant 5, a starter with no hints is still a valid starter. State it when the
 * shape branches, since the fallback lays unpositioned nodes out in a row.
 */
export const ScenarioDesignStarter = z.object({
  nodes: z.array(NodeInstance).min(1),
  edges: z.array(Edge),
  layout: z.record(z.string(), LayoutHint).optional(),
  /**
   * Zones, ownership, deployments — the boxes a rule can reason across.
   */
  groups: z.array(Group).optional(),
  /** How an edge is drawn — a pinned side, a bend — keyed by edge id, exactly as on `Design`. */
  routes: z.record(z.string(), EdgeRoute).optional(),
});
export type ScenarioDesignStarter = z.infer<typeof ScenarioDesignStarter>;

export const Scenario = SchemaFileBase.extend({
  schema: z.literal("kzkt/scenario@1"),
  title: z.string(),
  difficulty: z.enum(["easy", "medium", "hard"]),
  brief: z.string(),
  requirements: z.array(z.string()),
  workload: WorkloadInput,
  objectives: z.array(Objective),

  /**
   * A system that already exists. Absent means the board opens on the entry
   * node alone and the user builds from nothing.
   */
  starter: ScenarioDesignStarter.optional(),
})
  /**
   * Every request class has somewhere to enter.
   */
  .superRefine((scenario, context) => {
    const reachable = new Set(
      scenario.starter ? scenario.starter.nodes.map((node) => node.id) : [SCENARIO_ENTRY_NODE_ID],
    );

    scenario.workload.requestClasses.forEach((requestClass, index) => {
      if (reachable.has(requestClass.entryNodeId)) return;

      context.addIssue({
        code: "custom",
        path: ["workload", "requestClasses", index, "entryNodeId"],
        message: scenario.starter
          ? `\`${requestClass.entryNodeId}\` is not a node in this scenario's starter, so this request class enters nowhere and its traffic is silently dropped. The starter has: ${[...reachable].join(", ")}.`
          : `A scenario with no starter opens on the entry node alone, so \`entryNodeId\` has to be \`${SCENARIO_ENTRY_NODE_ID}\` — \`${requestClass.entryNodeId}\` enters nowhere and its traffic is silently dropped.`,
      });
    });
  });
export type Scenario = z.infer<typeof Scenario>;
