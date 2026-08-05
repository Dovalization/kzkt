import { z } from "zod";

import { NumericValue, SchemaFileBase, Unit } from "./shared";

export const TrafficClass = z.object({
  id: z.string(),
  label: z.string(),

  /**
   * Where this class ENTERS the graph — any node, not just the front door.
   *
   * This is the part that's easy to miss: batch and analytics traffic almost
   * never arrives via the client. It comes from a scheduler, a worker, a
   * replication process. If load could only enter at a single entry point,
   * you couldn't express the most common third class even after adding it.
   */
  source: z.string(),

  /**
   * A share of `rps` (scales with the traffic slider) or an absolute rate
   * (independent of it). User read/write splits are shares; batch is absolute.
   */
  rate: z.union([z.object({ share: z.number() }), z.object({ rps: NumericValue })]),

  /**
   * What this class does to the data, for the archetypes whose behaviour
   * depends on it.
   *
   * A closed pair, unlike `id`, and deliberately: this is not a label, it is
   * the discriminator a cache reads to decide whether it can absorb a request
   * at all. `"batch"` or `"analytics"` are not missing values — they describe
   * where traffic comes from, which `source` and `rate` already say.
   *
   * Optional, and absent means read. Every workload in existence predates it,
   * and requiring it would invalidate every stored row to state what they all
   * already mean.
   */
  kind: z.enum(["read", "write"]).optional(),

  payloadBytes: NumericValue.optional(),
  /** Legend colour on the canvas. */
  color: z.string().optional(),
});
export type TrafficClass = z.infer<typeof TrafficClass>;
/** Resolved — `kind` is optional on the class and absent means read. */
export type TrafficClassKind = NonNullable<TrafficClass["kind"]>;

export const WorkloadSpec = z.object({
  /**
   * Headline user-facing traffic figure. The traffic slider multiplies this,
   * so share-based classes scale with it and absolute ones don't — which is
   * the correct behaviour: turning up user traffic doesn't speed up your
   * nightly batch job.
   */
  rps: NumericValue,

  /**
   * Traffic classes. An open set, not an enum — a scenario declares whatever
   * it needs. Two (read/write) covers most cases; the point is that a third
   * doesn't require a schema change.
   */
  classes: z.array(TrafficClass),

  /** Named presets the user can flip between. */
  profiles: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        rps: NumericValue,
        classes: z.array(TrafficClass.partial()).optional(),
      }),
    )
    .optional(),
});
export type WorkloadSpec = z.infer<typeof WorkloadSpec>;

/**
 * The unit each metric has to be written in, which is what makes `engine/slo.ts`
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
  /** Condition that triggers the beat, e.g. traffic ≥ 4x. */
  at: z.object({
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

export const Scenario = SchemaFileBase.extend({
  schema: z.literal("sdc/scenario@1"),
  title: z.string(),
  difficulty: z.enum(["easy", "medium", "hard"]),
  brief: z.string(),
  requirements: z.array(z.string()),
  workload: WorkloadSpec,
  slos: z.array(Slo),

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
});
export type Scenario = z.infer<typeof Scenario>;
