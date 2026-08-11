import { solve } from "@/simulation/solver";
import { exceedance, isWaitEligible } from "@/simulation/solver/edge";
import { queueingFactor, resolveCapacity } from "@/simulation/solver/node";

import { applyCommands } from "./commands";

import type { Design } from "./design";
import type { Command } from "./history";
import type { ComponentDef, SolverField } from "@/registry/component";
import type { Fix, NumericPredicate, Rule } from "@/registry/rule";
import type { Finding, FindingSubject, SolveInput, SolveResult } from "@/simulation/output";
import type { ResolvedCapacity } from "@/simulation/solver/node";

/**
 * Resolves a `Rule.fix` against one subject of a fired finding into the
 * `Command`s that clear it — more than one only when a single subject needs
 * more than one field changed, which the leader bound forces on a sharded
 * datastore (`docs/MILESTONE-13.md`): `replicas` alone cannot clear
 * `utilisation` past `shardCount × rpsPerReplica` no matter how high it
 * goes, so the fix raises `shardCount` too.
 *
 * Deliberately narrow: only `replicas` on a node and `mode`/`fanout`/
 * `timeoutMs` on an edge are wired, because those are the only fields the
 * six rules with a `fix` name as of `docs/MILESTONE-12.md`. A fix naming
 * anything else throws rather than guessing a `Command` shape for it — the
 * same posture `kubernetes-import`'s `componentIdFor` already takes toward a
 * resource it cannot confidently map.
 *
 * Pure and headless, matching `diff.ts`'s own precedent one file over: the
 * caller already has a fired `Finding` in hand, and every mechanism here
 * reads only what it needs to compute the `Command`s that would clear it —
 * never `evaluateRules`. Most of it also never calls `solve()`.
 * `resolveCapacity` resolves a node's DECLARED capacity from its params,
 * the identical pure lookup `matchesNode` already does for every
 * solved-state predicate. `capacityForUtilisation`/`capacityForTimeoutRate`
 * read the `solution` argument's already-computed `offeredRps` once, then
 * search a LOCAL, pure capacity formula for the minimum `replicas` that
 * clears the boundary — evaluating that formula many times is not the same
 * thing as calling `solve()` once. `capacitySearch` is the one exception:
 * `amplification` is a genuine fixed-point output with no local formula to
 * search instead, so it builds a candidate `Design` through the real
 * `Command`s this fix would issue and calls `solve()` on it directly, once
 * per candidate the search tries.
 */

/**
 * Thrown only for "the search exhausted its bound without clearing" — every
 * other throw in this file means a rule declares a `fix` shape `resolveFix`
 * was never taught to build, an authoring bug in the rule itself. This one
 * means the mechanism worked and correctly found nothing capacity can do,
 * `docs/MILESTONE-13.md`'s own tested case for both `datastore.hot-partition`
 * and `breaker.would-be-tripping`. A caller resolving a fix on a user's
 * behalf — `fix-preview.tsx` — needs to tell those apart: one is a message
 * worth showing, the other is a bug worth crashing loudly over.
 */
export class FixUnreachable extends Error {}

const parseFieldPath = (field: string): { endpoint?: "from" | "to"; bareField: string } => {
  if (field.startsWith("from."))
    return { endpoint: "from", bareField: field.slice("from.".length) };
  if (field.startsWith("to.")) return { endpoint: "to", bareField: field.slice("to.".length) };
  return { bareField: field };
};

/**
 * The raw predicate `match` already states for `field` — read once and used
 * for two things: computing the clearing value, and (for `mode`, which
 * carries no numeric boundary) knowing what the "other" value even is.
 *
 * Only meaningful when a fix's clearing value is derived from `match`
 * itself (Tier 1a). A Tier 1b fix's `field` (`timeoutMs`) deliberately does
 * not appear in `match` at all — the rule states `hasTimeout: false`, a
 * presence check on a different field name — so this is never called for
 * those two rules; `resolveFix` reads `fix.valueFrom` instead.
 *
 * `Record<string, unknown>` rather than a typed lookup because `field` is an
 * author-supplied string, not a literal this function knows ahead of time —
 * the same dynamism `EdgePredicate`'s own shape does not need, since a rule
 * writes `mode: sync` directly rather than through a path.
 */
const predicateValueFor = (rule: Rule, field: string): unknown => {
  const { match } = rule;
  const { endpoint, bareField } = parseFieldPath(field);

  if (match.kind === "node") {
    if (endpoint) {
      throw new Error(
        `resolveFix: "${rule.id}" is node-kind, so "${field}" cannot name an edge endpoint`,
      );
    }
    return (match.where.node as Record<string, unknown>)[bareField];
  }

  if (match.kind !== "edge") {
    throw new Error(
      `resolveFix: "${rule.id}"'s match is a "${match.kind}" composition — fixes are not resolved through all/any/none yet`,
    );
  }

  const edgeWhere = match.where.edge as Record<string, unknown>;
  if (!endpoint) return edgeWhere[bareField];

  const endpointPredicate = edgeWhere[endpoint] as { node?: Record<string, unknown> } | undefined;
  if (!endpointPredicate?.node) {
    throw new Error(
      `resolveFix: "${rule.id}"'s match states no "${endpoint}" clause to read "${field}" from`,
    );
  }
  return endpointPredicate.node[bareField];
};

/**
 * The boundary on the non-matching side of a predicate `match` already
 * states — never a guess, and never a value invented beyond what the rule
 * itself already committed to. Only `eq`/`gt` exist across every fix shipped
 * so far; anything else is a rule this mechanism was never taught to clear,
 * and it says so rather than picking a boundary that might not.
 */
const clearingNumericValue = (value: unknown, field: string): number => {
  const bounds: NumericPredicate =
    typeof value === "number" || (typeof value === "object" && value !== null)
      ? (value as NumericPredicate)
      : (() => {
          throw new Error(
            `resolveFix: "${field}" is not a NumericPredicate in this rule's own match`,
          );
        })();

  const asComparison = typeof bounds === "number" ? { eq: bounds } : bounds;
  if (asComparison.eq !== undefined) return asComparison.eq + 1;
  if (asComparison.gt !== undefined) return asComparison.gt;

  throw new Error(
    `resolveFix: "${field}"'s predicate isn't a shape this mechanism can clear yet (only eq/gt are handled)`,
  );
};

/**
 * The boundary a `NumericPredicate` states, for a caller doing its own
 * algebra to approach it from below — distinct from `clearingNumericValue`,
 * which names the next DISCRETE value past a static boundary. `utilisation`
 * is a continuous ratio: there is no "next value," only the threshold
 * itself. Only `gte`/`gt` exist across every rule this reads today.
 */
const upperBoundOf = (value: unknown, field: string): number => {
  if (typeof value !== "object" || value === null) {
    throw new Error(`resolveFix: "${field}" is not a NumericPredicate in this rule's own match`);
  }
  const bounds = value as Exclude<NumericPredicate, number>;
  if (bounds.gte !== undefined) return bounds.gte;
  if (bounds.gt !== undefined) return bounds.gt;

  throw new Error(
    `resolveFix: "${field}"'s predicate isn't a shape this mechanism can invert yet (only gte/gt are handled)`,
  );
};

/**
 * `capacityFrom`'s own effectiveRps formula (`src/simulation/solver
 * /node.ts`), replayed for a hypothetical `replicas`/`shardCount` rather
 * than a node's declared ones — the one piece of capacity arithmetic every
 * capacity-based fix in this file evaluates a candidate against. Never calls
 * `solve()`: every input is either declared capacity or a value already
 * read from the current solution.
 *
 * The `shardCount > 1` branch matters on its own: an unsharded component
 * (`shardCount: 1`) scales linearly with `replicas` forever, no leader
 * bound at all. Capping `evenKeyRps` at `min(replicas, shardCount) ×
 * rpsPerReplica` unconditionally — an earlier version of this file did —
 * silently caps an ordinary service's capacity at one replica's worth for
 * any `replicas` beyond 1, since `min(replicas, 1)` is `1` regardless of
 * how large `replicas` gets. `datastore.hot-partition` never exercises this
 * gap (`skewPenalty` structurally cannot fire on a `shardCount: 1` node —
 * see below), which is how it shipped unnoticed; `capacityForTimeoutRate`,
 * whose callee is any archetype at all, would have hit it immediately.
 */
const effectiveRpsFor = (
  resolved: ResolvedCapacity,
  replicas: number,
  shardCount: number,
): number => {
  const { keySkew } = resolved.sharding;
  const evenShare = 1 / shardCount;
  const hottestShardShare = evenShare + keySkew * (1 - evenShare);
  const nominalRps = replicas * resolved.rpsPerReplica;
  const evenKeyRps =
    shardCount > 1 ? Math.min(nominalRps, shardCount * resolved.rpsPerReplica) : nominalRps;
  return evenKeyRps / (shardCount * hottestShardShare);
};

/**
 * The smallest integer `n ≥ from` for which `clears(n)` holds, given
 * `clears` is monotonic — false up to some point, true from then on, which
 * every capacity-based fix in this file satisfies: more replicas never
 * makes latency or utilisation worse. Doubles to find an upper bound, then
 * bisects within it — local and pure, no `solve()` anywhere in it, unlike
 * the search `docs/MILESTONE-13.md` scopes for `solve.retry-storm`.
 * `undefined` if `giveUpAt` is reached without `clears` ever turning true —
 * a fix genuinely out of capacity's reach, not a failure of the search.
 */
const smallestClearing = (
  from: number,
  clears: (candidate: number) => boolean,
  giveUpAt: number,
): number | undefined => {
  if (clears(from)) return from;

  const upperBound = (candidate: number): number =>
    candidate >= giveUpAt || clears(candidate) ? candidate : upperBound(candidate * 2);
  const upper = upperBound(from * 2);
  if (!clears(upper)) return undefined;

  const bisect = (low: number, high: number): number => {
    if (high - low <= 1) return high;
    const mid = Math.floor((low + high) / 2);
    return clears(mid) ? bisect(low, mid) : bisect(mid, high);
  };
  return bisect(from, upper);
};

/** Large enough that reaching it means a fix is genuinely out of capacity's
 *  reach, not that the search gave up early — `smallestClearing`'s doubling
 *  gets here in under twenty evaluations regardless of the starting point. */
const CAPACITY_SEARCH_GIVE_UP_AT = 100_000;

/**
 * What a capacity search concluded. The param key travels with the shard
 * count rather than being re-derived where the command is built, because it
 * is the thing that had to exist before the search was allowed to propose a
 * shard move at all.
 */
interface CapacityFix {
  replicas: number;
  shard?: { paramKey: string; count: number };
}

/**
 * The param key that feeds a solver field on this component, or `undefined`
 * if none does.
 *
 * A `setParam` command names a PARAM key, and `affects` is the only thing that
 * says which key feeds which solver field. Both shard-raising sites here used
 * to spell the literal `"shardCount"` — correct for three of the four sharded
 * components and wrong for `stream.log`, whose dial is `partitions`. Since
 * `overriddenCapacity` only walks keys the component declares, that literal
 * would have written a param nobody reads: a fix that reports success and
 * changes nothing.
 */
const paramKeyAffecting = (
  component: ComponentDef | undefined,
  field: SolverField,
): string | undefined =>
  component?.params.find((spec) => spec.kind === "number" && (spec.affects ?? []).includes(field))
    ?.key;

/**
 * The search shape every capacity-based fix in this file shares: unbounded
 * if the node isn't sharded at all, `replicas` alone below the leader
 * bound, `replicas = shardCount = N` jointly past it — raising `shardCount`
 * changes `hottestShardShare` too (a bigger key space dilutes the hot key's
 * share toward `keySkew`, never below it), so both move together rather
 * than as two independent searches. `clearsAt(replicas, atShardCount)` is
 * the one thing that differs between fixes; everything about WHERE to
 * search is identical.
 *
 * `shardParamKey` is what makes the joint branch legal. Every sharded
 * component in the corpus does expose a param reaching `shardCount` today, so
 * this guard is defensive rather than load-bearing — but nothing requires one,
 * and a component that declares `capacity.sharding` with no such param would
 * otherwise get a proposal it has no way to apply. Past the leader bound with
 * no key, the honest answer is that there is no fix within reach, which is the
 * same answer the search already gives when the numbers cannot clear.
 *
 * The bug that motivated this was the key itself, not the absence of one:
 * `stream.log` spells its dial `partitions`, and a hardcoded `"shardCount"`
 * wrote a param it does not declare.
 */
const searchCapacity = (
  rule: Rule,
  subjectId: string,
  shardCount: number,
  shardParamKey: string | undefined,
  clearsAt: (replicas: number, atShardCount: number) => boolean,
): CapacityFix => {
  const noFixWithinReach = (): Error =>
    new FixUnreachable(
      `resolveFix: "${rule.id}" has no capacity fix within reach for "${subjectId}" — the offered load exceeds what any amount of capacity here can serve`,
    );

  if (shardCount <= 1) {
    const unbounded = smallestClearing(
      1,
      (n) => clearsAt(n, shardCount),
      CAPACITY_SEARCH_GIVE_UP_AT,
    );
    if (unbounded === undefined) throw noFixWithinReach();
    return { replicas: unbounded };
  }

  const belowLeaderBound = smallestClearing(1, (n) => clearsAt(n, shardCount), shardCount);
  if (belowLeaderBound !== undefined) return { replicas: belowLeaderBound };

  if (shardParamKey === undefined) throw noFixWithinReach();

  const joint = smallestClearing(shardCount + 1, (n) => clearsAt(n, n), CAPACITY_SEARCH_GIVE_UP_AT);
  if (joint === undefined) throw noFixWithinReach();
  return { replicas: joint, shard: { paramKey: shardParamKey, count: joint } };
};

/**
 * The minimum `replicas` — and, past the leader bound, `shardCount` too —
 * that brings a node's `utilisation` under the boundary its own rule
 * states. Reads the currently solved `offeredRps` once, safe here unlike
 * Tier 1b's rejected solved-p99 idea: `offeredRps` is upstream-determined,
 * not inflated by this node's own saturation. `docs/MILESTONE-13.md` has
 * the derivation.
 *
 * `skewPenalty` never enters this: it reduces to `1 + keySkew ×
 * (shardCount − 1)`, independent of `replicas` entirely, so capacity can
 * only ever clear the `utilisation` conjunct — never the `skewPenalty` one,
 * which `keySkew` alone moves, and `keySkew` is off-limits as a fix
 * (asserted the same way `hitRate` is).
 */
const capacityForUtilisation = (
  rule: Rule,
  subject: FindingSubject,
  design: Design,
  components: ReadonlyMap<string, ComponentDef>,
  solution: SolveResult,
): CapacityFix => {
  if (subject.kind !== "node") {
    throw new Error(
      `resolveFix: "${rule.id}"'s capacityForUtilisation value source needs a node subject`,
    );
  }
  const node = design.nodes.find((candidate) => candidate.id === subject.id);
  if (!node) {
    throw new Error(`resolveFix: node "${subject.id}" named by the finding is not in this design`);
  }
  const offeredRps = solution.nodes[subject.id]?.offeredRps;
  if (offeredRps === undefined) {
    throw new Error(`resolveFix: node "${subject.id}" has no solved state to read offeredRps from`);
  }

  const boundary = upperBoundOf(predicateValueFor(rule, "utilisation"), "utilisation");
  const component = components.get(node.component);
  const resolved = resolveCapacity(node, component);
  const clearsAt = (replicas: number, atShardCount: number): boolean =>
    offeredRps / effectiveRpsFor(resolved, replicas, atShardCount) < boundary;

  return searchCapacity(
    rule,
    subject.id,
    resolved.sharding.shardCount,
    paramKeyAffecting(component, "shardCount"),
    clearsAt,
  );
};

/**
 * The minimum `replicas` on an edge's `to` node — and, past the leader
 * bound, `shardCount` too — that brings the edge's own `timeoutRate` under
 * the boundary its rule states.
 *
 * Unlike `capacityForUtilisation`, there is no one clean formula to invert:
 * a node's own latency is `min(serviceTime × congestion, serviceTime +
 * drainTime)` — a bounded queue's drain-time cap, piecewise — before
 * `exceedance`'s log-normal survival function turns that into a timeout
 * rate. `docs/MILESTONE-13.md` has the reasoning for searching this rather
 * than inverting it symbolically: every stage is easy to evaluate FORWARD,
 * hard to invert as one expression, and the composed function is still
 * monotonic — more capacity never raises a timeout rate — so
 * `smallestClearing` finds the answer the same way bisection finds a root
 * with no formula for one.
 *
 * Two preconditions keep the currently-solved `offeredRps` valid across
 * every candidate this searches — the same reasoning that kept a saturated
 * callee's SOLVED p99 out of Tier 1b's timeout fix, generalized to two ways
 * a fixed `offeredRps` can quietly stop being true:
 *
 * - The callee must have no wait-eligible outgoing edge of its own
 *   (`isWaitEligible`). A callee that itself waits on something downstream
 *   has latency this fix cannot attribute — capacity here might not be
 *   where it is needed.
 * - The edge must declare no retry. A retried edge's offered load falls as
 *   the callee's failure rate falls, which is exactly the feedback loop
 *   `solve.retry-storm` is scoped to search over instead.
 *
 * Both throw rather than guess. A third precondition is narrower but real:
 * `timeoutMs` must be declared uniformly, not per segment — the solved
 * `timeoutRate` this rule reads is attempt-weighted across segments, and
 * inverting that against several different declared thresholds at once
 * is not built.
 */
const capacityForTimeoutRate = (
  rule: Rule,
  subject: FindingSubject,
  design: Design,
  components: ReadonlyMap<string, ComponentDef>,
  solution: SolveResult,
): CapacityFix => {
  if (subject.kind !== "edge") {
    throw new Error(
      `resolveFix: "${rule.id}"'s capacityForTimeoutRate value source needs an edge subject`,
    );
  }
  const edge = design.edges.find((candidate) => candidate.id === subject.id);
  if (!edge) {
    throw new Error(`resolveFix: edge "${subject.id}" named by the finding is not in this design`);
  }
  if (edge.retry !== undefined) {
    throw new Error(
      `resolveFix: "${rule.id}" cannot fix "${subject.id}" — a declared retry makes its offered load depend on the very capacity this fix would change`,
    );
  }
  if (typeof edge.timeoutMs !== "number") {
    throw new Error(
      `resolveFix: "${rule.id}" cannot fix "${subject.id}" — its timeoutMs is declared per segment, not as one uniform value`,
    );
  }
  const timeoutMs = edge.timeoutMs;

  const callee = design.nodes.find((candidate) => candidate.id === edge.to.node);
  if (!callee) {
    throw new Error(`resolveFix: "${rule.id}"'s callee "${edge.to.node}" is not in this design`);
  }
  const hasDownstreamWait = design.edges.some(
    (candidate) => candidate.from.node === callee.id && isWaitEligible(candidate),
  );
  if (hasDownstreamWait) {
    throw new Error(
      `resolveFix: "${rule.id}" cannot fix "${subject.id}" — "${callee.id}" waits on something of its own, so this fix cannot attribute latency past its own capacity`,
    );
  }

  const offeredRps = solution.nodes[callee.id]?.offeredRps;
  if (offeredRps === undefined) {
    throw new Error(`resolveFix: node "${callee.id}" has no solved state to read offeredRps from`);
  }

  const boundary = upperBoundOf(predicateValueFor(rule, "timeoutRate"), "timeoutRate");
  const resolved = resolveCapacity(callee, components.get(callee.component));

  // `capacityFrom`'s own capacity math feeds `queueingFactor`'s congestion
  // multiplier and the drain-time cap `walkNode` (`graph.ts`) computes for a
  // bounded queue, replayed here for a candidate rather than for the
  // callee's declared numbers. `shedAbove` still applies: a shedding node's
  // SERVED rate — not its offered one — sets the operating point, exactly
  // as it does in the real walk.
  const clearsAt = (replicas: number, atShardCount: number): boolean => {
    const effectiveRps = effectiveRpsFor(resolved, replicas, atShardCount);
    if (effectiveRps <= 0) return false;
    const servedRps = Math.min(offeredRps, effectiveRps * resolved.shedAbove);
    const congestion = queueingFactor(servedRps / effectiveRps);
    const drainMs = ((resolved.queueDepth * replicas) / effectiveRps) * 1000;
    const ownP99 = Math.min(
      resolved.serviceTimeMs.p99 * congestion,
      resolved.serviceTimeMs.p99 + drainMs,
    );
    const ownP50 = Math.min(
      resolved.serviceTimeMs.p50 * congestion,
      resolved.serviceTimeMs.p50 + drainMs,
    );
    return exceedance(ownP50, ownP99, timeoutMs) < boundary;
  };

  return searchCapacity(
    rule,
    subject.id,
    resolved.sharding.shardCount,
    paramKeyAffecting(components.get(callee.component), "shardCount"),
    clearsAt,
  );
};

/**
 * The minimum `replicas` on an edge's `to` node — and, past the leader
 * bound, `shardCount` too — that brings the edge's own `amplification`
 * under the boundary its rule states.
 *
 * The one `valueFrom` kind that calls `solve()`. `amplification`
 * (`src/simulation/solver/edge.ts`, `attemptedRps / baseRps`) is a genuine
 * fixed-point output: retried load raises offered load, which raises
 * failure rate, which raises retries. There is no algebraic shortcut and no
 * local formula to search instead — through a cycle Phase 2 built
 * specifically because it doesn't have one. So `clearsAt` builds a
 * candidate `Design` through the exact `Command`s this fix would issue
 * (`applyCommands`, the same mutation path a hand-made edit takes) and
 * calls the real `solve()` on it, reusing `searchCapacity`'s shardCount-aware
 * three-phase search shape unchanged — only how a candidate is evaluated
 * differs from the other two capacity fixes, not where the search looks.
 *
 * Assumed monotonic — more capacity on the saturated callee strictly
 * reduces its own failure rate, hence the retries landing back on it, hence
 * `amplification` — confirmed by a test against real solved numbers, not
 * asserted here. A candidate that leaves the solve unsettled (still
 * converging, oscillating, or growing without bound) is never treated as
 * clearing: `amplification` at an unsettled solve is the last pass, not a
 * fixed point, the same reasoning the rule's own `supersededBy` already
 * applies to the un-searched case.
 *
 * Neither precondition the other two capacity fixes need applies here. "No
 * downstream wait on the callee" existed because a hand-rolled local
 * formula cannot attribute latency past one node — a real `solve()` call
 * walks the whole graph correctly regardless of how deep the callee's own
 * dependencies go. "No retry on the fixed edge" existed to keep a
 * local formula's fixed-`offeredRps` assumption valid — `solve()` has no
 * such assumption to protect, and retries are the entire reason this rule
 * fires in the first place.
 */
const capacitySearch = (
  rule: Rule,
  subject: FindingSubject,
  design: Design,
  components: ReadonlyMap<string, ComponentDef>,
  input: SolveInput,
): CapacityFix => {
  if (subject.kind !== "edge") {
    throw new Error(`resolveFix: "${rule.id}"'s capacitySearch value source needs an edge subject`);
  }
  const edge = design.edges.find((candidate) => candidate.id === subject.id);
  if (!edge) {
    throw new Error(`resolveFix: edge "${subject.id}" named by the finding is not in this design`);
  }
  const callee = design.nodes.find((candidate) => candidate.id === edge.to.node);
  if (!callee) {
    throw new Error(`resolveFix: "${rule.id}"'s callee "${edge.to.node}" is not in this design`);
  }

  const boundary = upperBoundOf(predicateValueFor(rule, "amplification"), "amplification");
  const component = components.get(callee.component);
  const resolved = resolveCapacity(callee, component);
  const shardParamKey = paramKeyAffecting(component, "shardCount");

  const clearsAt = (replicas: number, atShardCount: number): boolean => {
    const commands: Command[] = [{ op: "setReplicas", nodeId: callee.id, replicas }];
    if (shardParamKey !== undefined && atShardCount !== resolved.sharding.shardCount) {
      commands.push({
        op: "setParam",
        nodeId: callee.id,
        key: shardParamKey,
        value: atShardCount,
      });
    }
    const { design: candidateDesign } = applyCommands(design, commands);
    const candidateSolution = solve({ ...input, design: candidateDesign }, { components });
    if (candidateSolution.outcome !== "settled") return false;

    const amplification = candidateSolution.edges[subject.id]?.amplification;
    return amplification !== undefined && amplification < boundary;
  };

  return searchCapacity(rule, subject.id, resolved.sharding.shardCount, shardParamKey, clearsAt);
};

/**
 * The one value source Tier 1b needs — the edge's `to` node's own DECLARED
 * `serviceTimeMs`, never solved state. A saturated callee's SOLVED p99 is
 * exactly what this rule fires on, so deriving a protective timeout from it
 * would set the bound to "however slow it is while broken." The declared
 * number — `resolveCapacity`'s pure resolution of the component default
 * against the node's own params, the identical lookup a solved-state
 * predicate never touches — is the callee's healthy latency, independent of
 * current load. `docs/MILESTONE-12.md`'s step 0 has the full reasoning for
 * why this replaced the solved-p99 idea the doc first proposed.
 */
const calleeServiceTime = (
  valueFrom: Extract<NonNullable<Fix["valueFrom"]>, { kind: "calleeServiceTime" }>,
  rule: Rule,
  subject: FindingSubject,
  design: Design,
  components: ReadonlyMap<string, ComponentDef>,
): number => {
  if (subject.kind !== "edge") {
    throw new Error(
      `resolveFix: "${rule.id}"'s calleeServiceTime value source needs an edge subject`,
    );
  }
  const edge = design.edges.find((candidate) => candidate.id === subject.id);
  if (!edge) {
    throw new Error(`resolveFix: edge "${subject.id}" named by the finding is not in this design`);
  }
  const callee = design.nodes.find((candidate) => candidate.id === edge.to.node);
  if (!callee) {
    throw new Error(
      `resolveFix: "${rule.id}"'s callee node "${edge.to.node}" is not in this design`,
    );
  }

  const resolved = resolveCapacity(callee, components.get(callee.component));
  return Math.round(resolved.serviceTimeMs[valueFrom.percentile] * valueFrom.margin);
};

/** The node or edge a fix actually mutates, resolved from one subject of the
 *  fired finding rather than from the rule in the abstract — the same
 *  subject named in `Finding.subjects`. */
const resolveMutationTarget = (
  rule: Rule,
  subject: FindingSubject,
  design: Design,
  field: string,
): { kind: "node"; nodeId: string } | { kind: "edge"; edgeId: string } => {
  const { endpoint } = parseFieldPath(field);

  if (rule.match.kind === "node") {
    if (subject.kind !== "node") {
      throw new Error(`resolveFix: "${rule.id}" is node-kind but its finding named an edge`);
    }
    return { kind: "node", nodeId: subject.id };
  }

  if (subject.kind !== "edge") {
    throw new Error(`resolveFix: "${rule.id}" is edge-kind but its finding named a node`);
  }
  if (!endpoint) return { kind: "edge", edgeId: subject.id };

  const edge = design.edges.find((candidate) => candidate.id === subject.id);
  if (!edge) {
    throw new Error(`resolveFix: edge "${subject.id}" named by the finding is not in this design`);
  }
  return { kind: "node", nodeId: endpoint === "from" ? edge.from.node : edge.to.node };
};

export const resolveFix = (
  rule: Rule,
  subject: FindingSubject,
  design: Design,
  components: ReadonlyMap<string, ComponentDef>,
  solution: SolveResult,
  input: SolveInput,
): readonly Command[] => {
  const { fix } = rule;
  if (!fix) throw new Error(`resolveFix: "${rule.id}" declares no fix`);

  const target = resolveMutationTarget(rule, subject, design, fix.field);
  const { bareField } = parseFieldPath(fix.field);

  if (target.kind === "node") {
    if (bareField !== "replicas") {
      throw new Error(
        `resolveFix: "${rule.id}" fixes node field "${bareField}", which resolveFix cannot build a command for yet`,
      );
    }

    // `undefined` is Tier 1a: the clearing value comes straight off this
    // rule's own `match` boundary.
    if (fix.valueFrom === undefined) {
      const rawPredicateValue = predicateValueFor(rule, fix.field);
      return [
        {
          op: "setReplicas",
          nodeId: target.nodeId,
          replicas: clearingNumericValue(rawPredicateValue, fix.field),
        },
      ];
    }

    const capacity = ((): CapacityFix => {
      switch (fix.valueFrom.kind) {
        case "capacityForUtilisation":
          return capacityForUtilisation(rule, subject, design, components, solution);
        case "capacityForTimeoutRate":
          return capacityForTimeoutRate(rule, subject, design, components, solution);
        case "capacitySearch":
          return capacitySearch(rule, subject, design, components, input);
        default:
          // `calleeServiceTime` is the only remaining kind, and it names
          // `timeoutMs`, not `replicas` — a rule combining `field: replicas`
          // with it is a rule this mechanism was never taught to clear.
          throw new Error(
            `resolveFix: "${rule.id}" fixes "replicas" from a "${fix.valueFrom.kind}" value source, which resolveFix cannot build a command for yet`,
          );
      }
    })();

    const commands: Command[] = [
      { op: "setReplicas", nodeId: target.nodeId, replicas: capacity.replicas },
    ];
    if (capacity.shard) {
      commands.push({
        op: "setParam",
        nodeId: target.nodeId,
        key: capacity.shard.paramKey,
        value: capacity.shard.count,
      });
    }
    return commands;
  }

  if (bareField === "mode") {
    const rawPredicateValue = predicateValueFor(rule, fix.field);
    if (rawPredicateValue !== "sync" && rawPredicateValue !== "async") {
      throw new Error(`resolveFix: "${rule.id}" states a non-mode value for "mode"`);
    }
    return [
      {
        op: "patchEdge",
        edgeId: target.edgeId,
        patch: { mode: rawPredicateValue === "sync" ? "async" : "sync" },
      },
    ];
  }

  if (bareField === "fanout") {
    const rawPredicateValue = predicateValueFor(rule, fix.field);
    return [
      {
        op: "patchEdge",
        edgeId: target.edgeId,
        patch: { fanout: clearingNumericValue(rawPredicateValue, fix.field) },
      },
    ];
  }

  if (bareField === "timeoutMs") {
    if (!fix.valueFrom) {
      throw new Error(
        `resolveFix: "${rule.id}" fixes "timeoutMs" but declares no valueFrom to compute it from`,
      );
    }
    if (fix.valueFrom.kind !== "calleeServiceTime") {
      throw new Error(
        `resolveFix: "${rule.id}" fixes "timeoutMs" from a "${fix.valueFrom.kind}" value source, which resolveFix cannot build a command for yet`,
      );
    }
    return [
      {
        op: "patchEdge",
        edgeId: target.edgeId,
        patch: { timeoutMs: calleeServiceTime(fix.valueFrom, rule, subject, design, components) },
      },
    ];
  }

  throw new Error(
    `resolveFix: "${rule.id}" fixes edge field "${bareField}", which resolveFix cannot build a command for yet`,
  );
};

/**
 * `resolveFix` for every subject one finding names, as the single `Command`
 * applying "the fix" for that finding actually is.
 *
 * A finding names several subjects when a rule fires on more than one node
 * or edge at once (`findings-pipeline.ts`'s own "a rule firing on four edges
 * marks all four") — the claim is one rule, not one subject, so the fix is
 * one history entry too, wrapped in `batch` rather than applied as N
 * separate edits a single undo would only half reverse. Flattened before
 * deduplicating, not just mapped: `resolveFix` itself returns more than one
 * `Command` for a single subject when the leader bound forces both
 * `replicas` and `shardCount` to move (`docs/MILESTONE-13.md`), and those
 * belong in the same flat, deduplicated list a two-subject finding already
 * produces — not nested inside it. `cache.single-instance` firing on two
 * edges out of the same under-replicated cache resolves to the identical
 * `setReplicas` twice, and applying it once is the honest description of
 * what happened.
 */
export const resolveFixForFinding = (
  rule: Rule,
  finding: Pick<Finding, "subjects">,
  design: Design,
  components: ReadonlyMap<string, ComponentDef>,
  solution: SolveResult,
  input: SolveInput,
): Command => {
  const seen = new Set<string>();
  const commands = finding.subjects
    .flatMap((subject) => resolveFix(rule, subject, design, components, solution, input))
    .filter((command) => {
      const key = JSON.stringify(command);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

  const [only, ...rest] = commands;
  if (!only) throw new Error(`resolveFixForFinding: "${rule.id}"'s finding named no subjects`);
  return rest.length === 0 ? only : { op: "batch", label: rule.title, commands };
};
