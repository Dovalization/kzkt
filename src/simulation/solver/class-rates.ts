import { classEntryRatesFrom } from "../workload";
import { forClassOr } from "./by-class";

import type { ResolvedCapacity } from "./resolve-capacity";
import type { Edge } from "@/design/design";
import type { ComponentDef } from "@/registry/component";
import type { SolveInput } from "@/simulation/output";

/**
 * POPULATION-level load accounting: how much traffic (rps, per class) flows
 * where. `edgeReach`/`edgeContribution` take `Edge` for exactly that question
 * — what fraction of a source's requests go down this edge — and are tightly
 * bound to `forwardedFraction`'s cache-absorption logic three lines below,
 * which is why they stay here rather than joining `edge-call.ts`'s `edgeX`
 * family. `edge-call.ts` asks a different question of the same noun: does
 * ONE call succeed, how long does it wait — per-call outcome, not load.
 */

/**
 * Per-class request rates at a node — the vector this solver never collapses
 * to a scalar, per invariant 2.
 */
export type ClassRates = Map<string, number>;

export const totalFrom = (rates: ClassRates): number =>
  [...rates.values()].reduce((sum, rate) => sum + rate, 0);

/**
 * One node's per-class rates, empty when the map does not mention it.
 *
 * These maps are keyed by node and total over the design in practice, but
 * `Map.get` cannot say so, so call sites were spelling `x.get(id) ?? new Map()`
 * — naming the absent case at every read of a value that is always there. A
 * node nothing reaches carries nothing, which is the same answer.
 */
export const ratesAt = (byNode: ReadonlyMap<string, ClassRates>, nodeId: string): ClassRates =>
  byNode.get(nodeId) ?? new Map<string, number>();

/** Every class's rate at one node, summed. `0` for a node nothing reaches. */
export const totalAt = (byNode: ReadonlyMap<string, ClassRates>, nodeId: string): number =>
  totalFrom(ratesAt(byNode, nodeId));

export const addRate = (rates: ClassRates, classId: string, amount: number): void => {
  rates.set(classId, (rates.get(classId) ?? 0) + amount);
};

/**
 * Where each class enters, and at what rate.
 *
 * A share scales with the traffic slider and an absolute rate does not, which
 * is the correct behaviour rather than a simplification: turning up user
 * traffic does not speed up your nightly batch job. That rule lives in
 * `engine/workload` because the readout above the canvas quotes the same
 * numbers; this only groups them by the node they arrive at.
 */
export const entryRates = (input: SolveInput): Map<string, ClassRates> => {
  const entries = new Map<string, ClassRates>();

  classEntryRatesFrom(input.workload, input.trafficFactor ?? 1).forEach((entry) => {
    const atSource = entries.get(entry.source) ?? new Map<string, number>();
    addRate(atSource, entry.classId, entry.rps);
    entries.set(entry.source, atSource);
  });

  return entries;
};

/** Every traffic class id the workload declares, in declaration order. */
export const classIdsFrom = (input: SolveInput): readonly string[] =>
  input.workload.classes.map((each) => each.id);

/**
 * What a node passes downstream.
 *
 * A cache is the one archetype that absorbs rather than forwards: only the
 * misses reach whatever is behind it, and that single line is the difference
 * between a cache looking like a decoration and looking like the reason the
 * database survives.
 *
 * It absorbs READS. `cache.yaml` has said so since it was written — _"Does NOT
 * help writes — every write still reaches the datastore behind it"_ — and this
 * function ignored it, because `hitRate` is one number and a class was an
 * opaque id. A cache that absorbed 85% of a write class would have put the
 * model in direct contradiction with the registry copy the finding quotes.
 *
 * `isWriteClass` is required rather than defaulted, so adding a call site is a
 * decision the compiler makes you state.
 */
export const forwardedFraction = (
  component: ComponentDef | undefined,
  resolved: ResolvedCapacity | undefined,
  isWriteClass: boolean,
): number => (component?.archetype === "cache" && !isWriteClass ? 1 - (resolved?.hitRate ?? 0) : 1);

/**
 * What fraction of a source's requests for one class actually go down an edge.
 *
 * The forwarded fraction — a cache sends only its misses — times the edge's
 * `share`, and zero outright when `carries` excludes the class. Deliberately
 * NOT multiplied by `fanout`: reach is the probability a request takes this
 * path, and a request that fans out to 150 calls still took the path once.
 *
 * Extracted verbatim from the walk's own `reachOf`, which is the only reason
 * the arithmetic is written in this order. Two readers now — the latency walk,
 * which uses it to decide whether a child can hold a quantile, and
 * `edgeStates`, which uses it to decide which sibling sets the caller's wait.
 * They have to agree or the number an edge reports and the number its caller
 * reports would come from different sets of children.
 *
 * `edgeContribution` below does the same multiplication inline rather than
 * calling this. That is on purpose: floating-point multiplication is not
 * associative, so factoring it out would regroup `served × forwarded × fanout ×
 * share` and could move a settled number in its last bits. This function is
 * additive; it does not get to reorder anything that already ships.
 */
export function edgeReach(
  edge: Edge,
  classId: string,
  sourceComponent: ComponentDef | undefined,
  sourceResolved: ResolvedCapacity | undefined,
  isWriteClass: boolean,
): number {
  if (edge.carries && !edge.carries.includes(classId)) return 0;

  return (
    forwardedFraction(sourceComponent, sourceResolved, isWriteClass) *
    forClassOr<number>(edge.share, classId, 1)
  );
}

/**
 * One edge's contribution to its target's offered load, for one class —
 * forwarded fraction × fan-out × share, `0` when `carries` excludes the
 * class. The single site the propagation round and the readouts
 * (`contributorsTo`, `edgeStates`) all go through, so a cache's hit rate is
 * applied exactly once rather than risking three copies of the formula
 * drifting apart. Before this extraction, `contributorsTo` and `edgeStates`
 * omitted the forwarded fraction entirely — an edge leaving a cache with
 * `hitRate: 0.9` reported ten times the load that actually flowed.
 */
export function edgeContribution(
  edge: Edge,
  classId: string,
  servedFromSource: number,
  sourceComponent: ComponentDef | undefined,
  sourceResolved: ResolvedCapacity | undefined,
  isWriteClass: boolean,
): number {
  if (edge.carries && !edge.carries.includes(classId)) return 0;

  const forwarded = forwardedFraction(sourceComponent, sourceResolved, isWriteClass);
  const fanout = forClassOr<number>(edge.fanout, classId, 1);
  const share = forClassOr<number>(edge.share, classId, 1);

  return servedFromSource * forwarded * fanout * share;
}
