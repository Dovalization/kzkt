import { Edge, EdgeRoute, Group, LayoutHint, NodeInstance } from "kzkt/design/design";
import { SchemaFileBase, Unit } from "kzkt/primitives";
import { WorkloadInput } from "kzkt/simulation/workload";
import { z } from "zod";

/**
 * The unit each metric has to be written in, which is what makes `slo.ts`
 * total: it converts fractions to percent, and that is only right if those two
 * cannot arrive spelled any other way. `errorRate: 0.01, unit: count` is the
 * failure — it parses, reads as one percent, and grades against a threshold a
 * hundred times too large.
 */
const SLO_UNIT = {
  p95: "ms",
  p99: "ms",
  availability: "percent",
  errorRate: "percent",
  costMonthly: "usd_month",
} as const satisfies Record<string, Unit>;

/**
 * The id a scenario's entry node has, and the value a workload's `source`
 * points at to reach it.
 *
 * Here rather than beside `createScenarioSeedDesign` because it is this
 * context's word, not the factory's: a `TrafficSegment.source` naming a node
 * no starter contains injects no traffic, and the solver reports a serene,
 * entirely wrong zero. The check that catches it is the `superRefine` below.
 */
export const SCENARIO_ENTRY_NODE_ID = "client";

export const Slo = z
  .object({
    metric: z.enum(["p95", "p99", "availability", "errorRate", "costMonthly"]),
    op: z.enum(["<=", ">="]),
    value: z.number(),
    unit: Unit,
  })
  .superRefine((value, context) => {
    const expected = SLO_UNIT[value.metric];
    if (value.unit === expected) return;

    context.addIssue({
      code: "custom",
      path: ["unit"],
      message: `An SLO on \`${value.metric}\` is written in \`${expected}\`, not \`${value.unit}\`.`,
    });
  });
export type Slo = z.infer<typeof Slo>;

export const TeachingBeat = z.object({
  id: z.string(),
  /** Condition that triggers the beat, e.g. traffic ≥ 4x. Not a time — it was
   *  called `at`, which read as a timestamp beside two fields that are one. */
  trigger: z.object({
    trafficFactor: z.number().optional(),
    afterBeat: z.string().optional(),
  }),
  /** What the solver is expected to show. */
  expect: z.string(),
  /** The lesson. Shown after the fact in practice mode, never before. */
  lesson: z.string(),
  /** Component ids or rule ids that resolve it. */
  resolvedBy: z.array(z.string()).optional(),
});
export type TeachingBeat = z.infer<typeof TeachingBeat>;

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
   *
   * Absent until 2026-09-04, which was a schema gap wearing a content gap's
   * clothes. Three shipped rules key on a group tag (`network.cross-zone-sync-
   * call`, `ownership.crosses-into-datastore`, `spof.replicas-share-deployment`)
   * and no scenario could demonstrate any of them, because a starter had no way
   * to say a group existed. Worse than merely absent: Zod strips what it does
   * not know, so a `groups:` block in a scenario file parsed cleanly and
   * vanished — the same silent-drop failure `CLAUDE.md` names on
   * `kzkt.config.yaml`.
   */
  groups: z.array(Group).optional(),
  /**
   * How an edge is drawn — a pinned side, a bend — keyed by edge id, exactly as
   * on `Design`. The same schema gap `groups` was: `routes` has been on a design
   * since Phase 45 and no starter could carry one, so the corpus had no pinned
   * or bent edge anywhere and nothing that draws one was ever exercised against
   * a real board. Optional for invariant 5's reason, and absent on every starter
   * but the one that exists to have it.
   */
  routes: z.record(z.string(), EdgeRoute).optional(),
});
export type ScenarioDesignStarter = z.infer<typeof ScenarioDesignStarter>;

export const Scenario = SchemaFileBase.extend({
  schema: z.literal("sdc/scenario@1"),
  title: z.string(),
  difficulty: z.enum(["easy", "medium", "hard"]),
  brief: z.string(),
  requirements: z.array(z.string()),
  workload: WorkloadInput,
  slos: z.array(Slo),

  /**
   * A system that already exists. Absent means the board opens on the entry
   * node alone and the reader builds from nothing.
   */
  starter: ScenarioDesignStarter.optional(),

  /**
   * The guided path: what should break, in what order, and what fixes it.
   * Lets a scenario teach without the engine hardcoding a curriculum —
   * and gives practice mode something to grade against that isn't vibes.
   */
  beats: z.array(TeachingBeat).optional(),

  /** Extra criteria for the language layer, beyond what rules can check. */
  rubric: z
    .array(z.object({ id: z.string(), weight: z.number(), criterion: z.string() }))
    .optional(),
})
  /**
   * Every segment has somewhere to enter.
   *
   * This is the failure `tests/scenario-solve.test.ts` exists to catch, and it
   * belongs here instead: a `source` naming no node in the design injects
   * nothing, and the solver answers a calm, confident zero — no error, no
   * warning, every SLO passing on traffic that never arrived. A test catches it
   * for the scenarios someone thought to test; a check on the shape catches it
   * at load, naming the file and the field, for every scenario there will
   * ever be.
   *
   * Both branches are checkable, which is why this is worth writing at all. With
   * a starter the sources have to name its nodes; without one the design is the
   * lone entry node, so `client` is the only id that can resolve.
   */
  .superRefine((scenario, context) => {
    const reachable = new Set(
      scenario.starter ? scenario.starter.nodes.map((node) => node.id) : [SCENARIO_ENTRY_NODE_ID],
    );

    scenario.workload.segments.forEach((trafficSegment, index) => {
      if (reachable.has(trafficSegment.source)) return;

      context.addIssue({
        code: "custom",
        path: ["workload", "segments", index, "source"],
        message: scenario.starter
          ? `\`${trafficSegment.source}\` is not a node in this scenario's starter, so this segment enters nowhere and its traffic is silently dropped. The starter has: ${[...reachable].join(", ")}.`
          : `A scenario with no starter opens on the entry node alone, so \`source\` has to be \`${SCENARIO_ENTRY_NODE_ID}\` — \`${trafficSegment.source}\` enters nowhere and its traffic is silently dropped.`,
      });
    });
  });
export type Scenario = z.infer<typeof Scenario>;
