import { z } from "zod";

/**
 * The shared kernel: the vocabulary every context is built from.
 *
 * Four things and no more, which is what makes it a kernel rather than a
 * dumping ground — a unit, a number, a per request class value, and the header every
 * contributed file carries. Everything else that used to sit beside them is
 * owned by exactly one context and has gone there.
 *
 * `LoadStatus` stays, and it is the interesting one. It is solver output, so
 * `simulation` looks like its home — but the rule language matches on it too,
 * and that language is `registry`. A word two contexts must agree on is the
 * definition of a shared kernel; putting it in either would make the other
 * import a context it otherwise has no business knowing.
 *
 * `SchemaFileBase` and `buildByRequestClass` are construction material rather than part
 * of any document format.
 */

export const Unit = z.enum([
  "rps",
  "ms",
  "bytes",
  "percent",
  "share",
  "count",
  "connections",
  "requests",
  "jobs",
  "usd-per-month",
]);
export type Unit = z.infer<typeof Unit>;

/**
 * What the load does to a node's own capacity. Solver output — but Zod, and up here with the
 * shared vocabulary, because `NodePredicate` matches on it and the rule language is parsed from
 * contributor YAML. The rules read it until they move onto the node status.
 *
 * `down` breaks the idle→healthy→saturated ramp deliberately. It is not the far
 * end of "busy", it is a different kind of thing.
 */
export const LoadStatus = z.enum([
  "idle",
  "healthy",
  "queueing",
  "limited",
  "saturated",
  "shedding",
  "down",
]);
export type LoadStatus = z.infer<typeof LoadStatus>;

/**
 * What a node does now, as one word: its load status, or `failing` when errors come from what it
 * calls, or `unconverged` on a cycle whose load has no end value, or `retry-storm` on the target of
 * a call that the solve finds in a retry storm. The board, the inspector, the pins and the command
 * line all show this one.
 */
export const NodeStatus = z.enum([...LoadStatus.options, "failing", "unconverged", "retry-storm"]);
export type NodeStatus = z.infer<typeof NodeStatus>;

/**
 * A number in a position that may one day accept a computed value.
 *
 * An alias for `z.number()` rather than the thing itself, because it marks
 * every position such a value could occupy: reinstating the `Expr` escape hatch
 * is then one union arm, not a hunt through fifteen fields. Why the hatch was
 * removed, and when to re-ask, is ADR-014.
 */
export const NumericValue = z.number();
export type NumericValue = z.infer<typeof NumericValue>;

/**
 * A value that is either uniform across request classes, or specified per request class.
 *
 * One helper rather than parallel fields, so adding a request class never means adding
 * a property. Omitted request classes fall back to the uniform value.
 */
export const buildByRequestClass = <T extends z.ZodType>(inner: T) =>
  z.union([
    inner,
    z.object({
      byRequestClass: z.record(z.string(), inner),
      default: inner.optional(),
    }),
  ]);

/**
 * What a value rests on, for the values that an import wrote or that a user marked. The key
 * is the name of the field that the entry describes.
 *
 * In the kernel because the design and the workload both carry one, and `simulation` must not
 * import `design`. ADR-040 has the three sources and why an edit removes an entry.
 */
export const ProvenanceSource = z.enum(["measured", "derived", "assumed"]);
export type ProvenanceSource = z.infer<typeof ProvenanceSource>;

export const Provenance = z.record(z.string(), z.object({ source: ProvenanceSource }));
export type Provenance = z.infer<typeof Provenance>;

export const SchemaFileBase = z.object({
  /** e.g. "kzkt/component@1" — every file self-identifies for migration. */
  schema: z.string(),
  id: z.string(),
});
