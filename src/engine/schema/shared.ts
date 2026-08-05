import { z } from "zod";

/**
 * The vocabulary the other schema modules are built from.
 *
 * `SchemaFileBase` and `byClass` are exported for them rather than for consumers — they
 * are construction material, not part of the document format, and `index.ts`
 * is what the format is read from.
 */

export const Unit = z.enum(["rps", "ms", "bytes", "percent", "count", "usd_month"]);
export type Unit = z.infer<typeof Unit>;

/**
 * What a node is doing, as one word. Solver output — but Zod, and up here with
 * the shared vocabulary, because `NodePredicate` has to match on it and the
 * rule language is parsed from contributor YAML.
 *
 * `NodeState.status` is typed from this rather than repeating the union, so the
 * two cannot drift: a seventh status would otherwise be reportable by the
 * solver and unmatchable by every rule, silently.
 *
 * `down` breaks the idle→healthy→saturated ramp deliberately. It is not the far
 * end of "busy", it is a different kind of thing.
 */
export const NodeStatus = z.enum(["idle", "healthy", "queueing", "saturated", "shedding", "down"]);
export type NodeStatus = z.infer<typeof NodeStatus>;

/**
 * A number in a position that may one day accept a computed value.
 *
 * An alias for `z.number()` rather than the thing itself, because it marks
 * every position such a value could occupy: reinstating the `Expr` escape hatch
 * is then one union arm, not a hunt through fifteen fields. Why the hatch was
 * removed, and when to re-ask, is `docs/DESIGN.md` §3.
 */
export const NumericValue = z.number();
export type NumericValue = z.infer<typeof NumericValue>;

/**
 * A value that is either uniform across traffic classes, or specified per class.
 *
 * One helper rather than parallel fields, so adding a class never means adding
 * a property. Omitted classes fall back to the uniform value.
 */
export const byClass = <T extends z.ZodType>(inner: T) =>
  z.union([
    inner,
    z.object({
      byClass: z.record(z.string(), inner),
      default: inner.optional(),
    }),
  ]);

export const SchemaFileBase = z.object({
  /** e.g. "sdc/component@1" — every file self-identifies for migration. */
  schema: z.string(),
  id: z.string(),
  /** Free-form, for the palette and for attribution. */
  meta: z
    .object({
      title: z.string().optional(),
      author: z.string().optional(),
      license: z.string().optional(),
      tags: z.array(z.string()).optional(),
    })
    .optional(),
});

/**
 * The id a scenario's entry node has, and the value a workload's `source`
 * points at to reach it.
 *
 * Down here rather than beside `createScenarioSeedDesign` because it is a
 * contract between two schema files rather than a detail of the factory: a
 * `TrafficClass.source` naming a node no seed contains injects no traffic, and
 * the solver reports a serene, entirely wrong zero. That check lives on
 * `Scenario`, which cannot import from `engine/` without a cycle.
 */
export const SCENARIO_ENTRY_NODE_ID = "client";
