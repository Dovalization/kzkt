/**
 * Derived, never persisted.
 *
 * Nothing here is parsed, so nothing here is a Zod schema. These are plain
 * interfaces: they erase at build time, which keeps the solver free of a
 * runtime import — hence `import type` below, which is load-bearing rather
 * than stylistic — and they keep exact optionals, which `z.infer` would widen.
 */

import type { WorkloadInput } from "./workload";
import type { Design } from "kzkt/design/design";
import type { NodeStatus, Unit } from "kzkt/primitives";
import type { Severity } from "kzkt/registry/rule";

/**
 * `solve` MUST be pure: same input, same output, no ambient state, no clock,
 * no RNG (seed it if you need jitter).
 *
 * Purity is what makes run history cheap — you store designs, never results,
 * and re-derive on demand. It's also what makes diff meaningful: any
 * difference in output is attributable to a difference in input.
 *
 * `registryVersion` is pinned because a contributor editing cache.yaml would
 * otherwise silently rewrite your recorded past.
 */
export interface SolveInput {
  design: Design;
  workload: WorkloadInput;
  registryVersion: string;
  /** Traffic slider. Multiplies workload.rps. */
  trafficFactor?: number;
}

/**
 * Which of four ways a solve landed. Only `converged` means the numbers below
 * are a fixed point rather than the state of an iteration still in flight.
 *
 * Non-convergence is not an error — it is reported as a finding, not a stack
 * trace — but it is not the retry storm either. Bounded attempts and bounded
 * capacity mean a retry storm converges, to a terrible fixed point:
 * `retry.storm` fires on amplification at a SETTLED solution, not on
 * `converged: false`. `diverging` is the narrower, less interesting case a
 * cycle with no ceiling anywhere produces. See Phase 2 §4.
 */
export type SolveStatus = "converged" | "diverging" | "oscillating" | "unfinished";

/**
 * Which node to blame when the iteration did not settle, and in what sense.
 *
 * A union rather than one number, because the two cases measure genuinely
 * different things and there is no honest name for both. Normally the worst
 * node is the one furthest past its own ceiling. But the design that most often
 * fails to settle is a cycle in which NOTHING declares a ceiling — and there
 * the only available signal is how fast load is still moving. Reporting a
 * growth rate under a name that means a capacity ratio is how a number gets
 * read as five times over capacity when it means five percent per round.
 *
 * Both were `amplification` before, and neither was amplification.
 */
export type Divergence =
  | {
      kind: "over-capacity";
      nodeId: string;
      /**
       * Offered over what it can serve — the same quantity as
       * `NodeState.utilisation`, and `3` means it was asked for three times
       * what it can do.
       */
      trafficIntensity: number;
    }
  | {
      kind: "growth-per-iteration";
      nodeId: string;
      /** Round-over-round change as a fraction of the node's current load. */
      growthPerIteration: number;
    };

/**
 * Whether the fixed point was reached.
 *
 * **A predicate rather than a field, since 2026-08-25.** `SolveResult` carried a
 * `converged: boolean` beside `outcome`, and it was provably the same fact:
 * `classifyStalledStatus` returned every status but the one now called
 * `converged` (then `"settled"`), so the only site that wrote `converged: true`
 * also wrote `outcome: "settled"`. Two
 * places to read one fact is one place for them to disagree, and this one was on
 * the package's published surface where the disagreement would have shipped.
 */
export const isConverged = (result: { status: SolveStatus }): boolean =>
  result.status === "converged";

export interface SolveResult {
  status: SolveStatus;
  iterations: number;
  /** Absent when `status` is `"converged"`, or when no node carries any load. */
  divergence?: Divergence;
  nodes: Record<string, NodeState>;
  edges: Record<string, EdgeState>;
  system: {
    totalRps: number;
    p50: number;
    p95: number;
    p99: number;
    /**
     * The p50 and the p99 of each request type, at the entry nodes where it
     * enters — the maximum over them when a type enters at more than one.
     *
     * The headline pair above takes each quantile's maximum over the types on
     * its own, so its p50 and its p99 can come from two different types. This is
     * the pair of ONE type, which is what a header that names the type has to
     * show (A28). No number above moves.
     */
    byRequestClass: Record<string, { p50: number; p99: number }>;
    errorRate: number;
    availability: number;
    /**
     * Dimensionless total across every node. Always reported — a reading, not
     * a projection.
     *
     * No `costMonthly` sits beside it. `solve()` never sees a currency —
     * `scenario/objective.ts` is where `costUnits × a user-set rate` happens, the
     * one place a dollar figure is allowed to appear. A field here that
     * converted it would be a second place doing the same job, quietly.
     */
    costUnits: number;
  };
  findings: Finding[];
}

/**
 * `latencyP99Ms` attributed to where the time was spent.
 *
 * Three terms rather than the two the card first wanted, because "own work" is
 * two different facts a user would act on differently: `serviceMs` is what the
 * contributor declared this component costs, and `queueingMs` is what congestion
 * and the bounded queue added on top of it. One says "this component is slow",
 * the other says "this component is BUSY", and the fixes do not resemble each
 * other.
 */
export interface LatencySplit {
  /** Own work, as declared, with no congestion on it. */
  serviceMs: number;
  /** What the queueing factor and the drain plateau added to its own work. */
  queueingMs: number;
  /** Waiting on synchronous downstream calls — the term a node does not control. */
  callWaitMs: number;
}

/**
 * `errorRate` attributed to where the failure came from.
 *
 * Unlike `LatencySplit`, this does not SUM to `errorRate` — failure combines as
 * `1 - (1-a)(1-b)`, not by addition, because two independent chances to fail are
 * not additive. `combineErrorRates(nodeErrorRate, inheritedErrorRate)` reconstructs the total
 * instead, the same function that produced it.
 */
export interface ErrorBreakdown {
  /** This node's own failures: its declared baseline, plus whatever it sheds at the door. */
  nodeErrorRate: number;
  /** Inherited from what it calls synchronously — reach-weighted, retry- and fan-out-amplified. */
  inheritedErrorRate: number;
  /**
   * Already counted inside `inheritedErrorRate` — this is not a third thing to add
   * on top, it is `inheritedErrorRate` broken open one level further. A struggling
   * dependency and a breaker that has given up on it both raise `inheritedErrorRate`
   * the same way, and a user staring at one number cannot tell which is
   * happening. `0` on every node with no synchronous call through an edge that
   * declares `circuitBreaker.openShare` — most designs, so this is a plain
   * number rather than optional, the same reasoning `EdgeState.timeoutRate` uses.
   */
  breakerRejectedRate: number;
}

export interface NodeState {
  /** Totals across all request classes. */
  offeredRps: number;
  throughputRps: number;
  /**
   * The breakdown. This is what the vector buys beyond extensibility:
   * "at 320%, of which 78% is analytics reads" is a finding that points at a
   * fix. A scalar can never produce it.
   */
  byRequestClass?: Record<
    string,
    {
      offeredRps: number;
      throughputRps: number;
      errorRate: number;
      /** What the stated rate limit let in of this request class. Absent where the node states none. */
      conformingRps?: number;
    }
  >;
  utilisation: number; // >1 means saturated
  backlog: number;
  /**
   * Slots filled against slots available, for a component whose ceiling is
   * stated in connections rather than in requests per second.
   *
   * Absent everywhere else, and that absence is the discriminator the node face
   * reads: an app server has a concurrency limit too, but its ceiling is a rate
   * and its useful figure is a latency. Present only where
   * `ResolvedCapacity.isRateFromConcurrency` is set.
   *
   * Both numbers were already computed to decide `backlog` and `status` and
   * then dropped, so this exposes them rather than deriving anything new.
   * `backlog` is the OVERFLOW — `inFlight.count − inFlight.limit` — where this is the
   * in-flight count itself; a component at 72% has work in flight and no overflow at all.
   */
  inFlight?: { count: number; limit: number };
  /**
   * The rate limit the node states, and what it let in under it. Absent where it states none.
   * `limitRps` is absent for a limit per request class, which has no one total.
   */
  rateLimit?: { limitRps?: number; conformingRps: number };
  latencyP99Ms: number;
  /**
   * The median, of the request type that sets `latencyP99Ms`. So the two are the
   * pair of one type, which is the pair a user compares with a dashboard.
   *
   * The walk always computed it and the state published the tail only. It
   * covers the same wait as `latencyP99Ms`: own work, queueing, and synchronous
   * downstream work.
   */
  latencyP50Ms: number;
  /**
   * Where `latencyP99Ms` went. Sums to `latencyP99Ms`, and taken from the same
   * request class that produced it rather than collapsed separately.
   *
   * "343ms" cannot answer the question a user actually has, which is whether
   * this node is slow or WAITING on something slow — and those have different
   * fixes. Splitting own work from queueing separates them again: a slow
   * component and a busy one look identical in the total and do not resemble
   * each other in what you would do about it.
   *
   * Absent only before the first solve, like every other field here.
   */
  latencyP99BreakdownMs?: LatencySplit;
  errorRate: number;
  /**
   * Where `errorRate` came from — this node's own failures against whatever it
   * inherited from what it calls. Absent only before the first solve.
   *
   * Saturation drives failure via shedding, so the two correlate, but not
   * one-to-one: a generous `shedAbove` keeps `nodeErrorRate` low even while saturated,
   * and a struggling dependency can push `inheritedErrorRate` up while this node's own
   * capacity is fine. Reading `errorRate` alone cannot tell those apart.
   */
  errorBreakdown?: ErrorBreakdown;
  status: NodeStatus;

  /**
   * What `utilisation` would be if the key were distributed evenly. Absent
   * unless the component is sharded.
   *
   * The COUNTERFACTUAL, not the hot shard's own figure. That was the previous
   * field, `hottestShardUtilisation`, and it was algebraically `utilisation` —
   * `effectiveRps` already bounds capacity by the hottest shard's share (`toCapacity`),
   * so dividing offered load by it and computing the hot shard's own load
   * against a single shard's capacity are the same expression. The two agreed
   * to 1.1e-16, which is float noise, not a second measurement.
   *
   * A rule matching that was matching `utilisation` under another name, and the
   * proxy problem `NodePredicate` warns about was still there. This is a
   * genuinely different number: the gap between the two IS the skew penalty, so
   * "187% now, 47% if the key were even" is expressible, and a rule can require
   * that gap to be wide rather than merely require the store to be busy.
   */
  evenlyDistributedUtilisation?: number;

  /**
   * How many times over an even key would out-serve this one —
   * `nominalRps / effectiveRps`, precomputed. Absent unless the component is
   * sharded; `1` when the key is even.
   *
   * That is `utilisation / evenlyDistributedUtilisation` on READ traffic and
   * not otherwise: `utilisation` is write-charged and the counterfactual is
   * not, so under writes the two fields' ratio runs above this one
   * (scope-simulation-audit N2). The capacity ratio is the
   * one that stays meaningful at zero load, which is why it is the definition.
   *
   * The RATIO of the two fields above, as its own field, because the matcher
   * deliberately has no arithmetic: a rule wanting "over its ceiling AND skew
   * is most of why" needs the gap to be wide RELATIVE to the load, and two
   * absolute bounds cannot say that once the store is overloaded even on the
   * counterfactual — `evenlyDistributedUtilisation: { lt: 1 }` goes quiet at
   * exactly the loads where the skew is doing the most damage.
   */
  skewPenalty?: number;

  /**
   * The share of reads this cache answers without going downstream. Absent unless
   * the component is a cache.
   *
   * Resolved rather than the registry's default, so a node whose `hitRate` param was
   * turned down reports what the solver actually used. It is the one figure a cache
   * exists for and the card had no way to show it — every archetype was given the
   * same five figures, which is what made a cache indistinguishable from a service
   * apart from its name.
   *
   * Optional on the same precedent as the two fields above: a field present only
   * where the archetype makes it meaningful, rather than a zero everywhere else that
   * a user would take for a measurement.
   */
  hitRate?: number;

  /**
   * The machines this node settled at.
   *
   * `NodeInstance.replicas` for a fixed fleet, and the count an autoscaling
   * policy grew to for one that has it — which is why the board reads this
   * rather than the design. A card showing the declared four while the solver
   * charged for forty-eight would be the UI implying something the model does
   * not say, which `CLAUDE.md` names as the thing that loses an engineering
   * team permanently.
   */
  replicas: number;

  /**
   * The registry's `costUnits`, multiplied out across `replicas`. `0` for a
   * component that states none — a `client`, or a contributor who has not
   * gotten to it yet — which is why this is a plain number rather than
   * optional the way `hitRate` is: every node has a cost, even a zero one,
   * where only a `cache` has a hit rate at all.
   *
   * A reading over the settled design, not a term in the fixed point —
   * nothing here feeds back into capacity, latency or errors, and must not:
   * Phase 5 is explicit that cost does not get an opinion about
   * the physics.
   */
  costUnits: number;

  /**
   * The solver's working, not just its answer. Feeds "why is this 320%?"
   * in the inspector. Absent where the node has no capacity, a client, since
   * there is no utilisation to derive.
   *
   * Emit this from day one. Retrofitting means re-running instrumented,
   * and by then the solver has grown enough branches that the trace and
   * the computation drift apart.
   */
  derivation?: Derivation;
  /**
   * The working behind the rate a full thread pool lets through. Present only
   * where the pool binds.
   *
   * `poolWait` is the time a request keeps its thread beyond the mean hold,
   * and the node's latency includes it. It is not zero where the ceiling sits
   * on the step of a node it calls, and it names `waitedOnEdgeId`.
   */
  ceilingDerivation?: Derivation;
  /**
   * The call that holds the most of a full pool's threads: the largest rate
   * times mean wait among the edges that hold it. Present only where the pool
   * binds. The face names its target, because a full pool refuses requests
   * while the node it waits on reads healthy.
   */
  waitedOnEdgeId?: string;
}

export interface Derivation {
  /**
   * The solver's working, shown to the user — an equation, with an `=`, and
   * never evaluated. Distinct from anything the registry might one day
   * evaluate; see the `NumericValue` note above.
   *
   * e.g. "utilisation = offered / (replicas × replicaCapacityRps)"
   */
  equation: string;
  /** Named inputs, in the order they appear in the equation. */
  terms: { label: string; value: number; unit?: Unit; fromEdge?: string }[];
  result: number;
  /** Upstream edges contributing load, largest first. Clickable in the UI. */
  contributors?: { edgeId: string; requestClassId?: string; rps: number; sharePct: number }[];
}

export interface EdgeState {
  attemptedRps: number; // includes retries
  baseRps: number; // excludes retries
  /**
   * Per request class, and `timeoutRate` is here for the same reason `callerWaitMs`
   * is: `edge.ts` computes it per request class and then collapses it.
   *
   * The collapse is attempt-weighted and stays — an edge has one headline. What
   * it costs is the ASYMMETRY, and that asymmetry is central to this model
   * rather than incidental to it: `getForwardedShare` exists precisely because a
   * cache absorbs reads and not writes, and `cache.on-write-path` is a rule
   * about that. So an edge where writes are timing out and reads are sailing
   * through has one blended number and no way to say which half is which.
   *
   * `amplification` is not repeated here because it already falls out —
   * `attemptedRps / baseRps` for the request class is the request class's amplification.
   *
   * `waitMs` and `setsCallerWait` joined it once there was somewhere to read
   * them: the edge panel breaks the request classes out, where the board keeps one
   * line. They were computed per request class and discarded at the collapse for
   * three phases, which is the same shape as a bound nothing enforces.
   */
  byRequestClass?: Record<
    string,
    {
      attemptedRps: number;
      baseRps: number;
      timeoutRate: number;
      /**
       * What the caller waits on this edge FOR THIS REQUEST CLASS, and whether this
       * edge is the one it waits on.
       *
       * Absent together, and on the same terms as their headline
       * counterparts: an unawaited async edge is outside the caller's budget,
       * so there is no wait to report rather than a wait of zero.
       *
       * The headline keeps the worst request class's, which is one number because a
       * board has room for one. These are what that collapse discards — and
       * the asymmetry is the reason the vector exists: behind a cache, reads
       * are absorbed and writes go through, so the two can wait wildly
       * different amounts on the same edge and be critical for different ones.
       */
      waitMs?: { p50: number; p99: number };
      setsCallerWait?: { p50: boolean; p99: boolean };
    }
  >;
  amplification: number; // attempted / base — the retry-storm number
  timeoutRate: number;
  /**
   * How long the CALLER waits on this edge, per quantile track.
   *
   * Not "how much latency this edge contributes". There is no such number: a
   * node's `callWaitMs` is a `max` over its synchronous children, not a sum,
   * so sibling edges do not decompose additively and any percentage-of-budget
   * reading would be invented. This is the whole wait, for this one edge,
   * as if it were the only child.
   *
   * What an edge does to latency is TRANSFORM it. `getEdgeWaitMs` widens the
   * target's tail for fan-out, truncates it at `timeoutMs`, and multiplies by
   * the attempts the failure rate provokes — so a slow target behind a tight
   * timeout waits less than the target takes, and a flaky one behind three
   * attempts waits more. That is the failure model on the schema finally
   * producing a number.
   *
   * Both tracks, because they can name different children: `buildEdgeWaitsAt`
   * keeps a child only when its reach clears `1 − q`, so behind an 85%-hit cache the
   * store is in the p99 and absent from the p50. A p50 path is not the p99
   * path scaled down.
   *
   * ABSENT on an unawaited async edge, rather than zero. Fire-and-forget is
   * outside the caller's budget entirely — `awaitedEdges` never offers it
   * to the walk — and zero would read as "instant" for something that is not
   * being waited on at all. `Edge.awaited` is the escape hatch for
   * request/reply over a queue: set it, and this field is present exactly as
   * it would be for a synchronous downstream call.
   */
  callerWaitMs?: { p50: number; p99: number };
  /**
   * Whether this edge is the one its caller actually waits on — the argmax.
   *
   * The critical path, as a per-edge fact. Exactly one of a node's children
   * sets its `callWaitMs` at a given track, and until now that child was
   * computed and discarded inside `Math.max`. Reading it off the board is what
   * the derivation panel currently makes you do node by node.
   *
   * Per track for the same reason `callerWaitMs` is. False for an edge whose
   * reach cannot hold the quantile, and false when the winning wait is zero —
   * there is no critical path through a chain that waits for nothing.
   *
   * A tie marks every edge that achieves it. Two children with identical waits
   * genuinely both set the number, and picking one by document order would be
   * an answer the model does not have.
   */
  setsCallerWait?: { p50: boolean; p99: boolean };
  /**
   * Whether the caller's thread pool binds and this edge sets its wait at
   * either track: the call that holds each of the caller's threads.
   *
   * Then the caller refuses requests before the node it calls does, so the
   * node can be held just below its rate and read "shedding". This names the
   * node the caller waits on.
   */
  holdsCallerPool: boolean;
}

/*
 * There WAS a `breakerOpen: boolean` here, hardcoded to `false` and read by nothing.
 *
 * Removed because nothing could ever set it honestly, NOT because a breaker is unmodelled.
 *
 * Be careful with that distinction — an earlier version of this note got it wrong and said
 * no `Edge` field declared a breaker. `Edge.circuitBreaker` has existed since Phase 0, with
 * `errorRateThreshold`, `openMs` and `halfOpenProbes`, and `EdgePredicate.hasCircuitBreaker`
 * already matches on its presence. The claim came from grepping `breaker` against a field
 * spelled `circuitBreaker`.
 *
 * What was true: this field was hardcoded `false`, no logic computed it, and no rule or panel
 * read it. A field on the output shape that cannot vary reads as implemented when you grep
 * for it — which is how it misled a reader of `node-frame`, where a note listed it as
 * something merely awaiting a surface.
 *
 * And it cannot vary, which is the substantive point. `openMs` is a DURATION: a breaker trips
 * after N failures in a window and stays open for T milliseconds, so "is it open" is a
 * question about a moment. This solver is closed-form steady state with no clock (invariant
 * 1), so its answer is either permanently open or permanently closed — the interesting part
 * collapsed away. The presence of `openMs` in the input is itself the evidence: a
 * time-parameterised mechanism has no steady-state boolean.
 *
 * What a clockless model CAN say is a claim about the design rather than about a moment:
 * "this edge fails often enough that its breaker would be tripping". That is a Rule, it can
 * read `timeoutRate` and the walked failure rate, and half of it exists —
 * `hasCircuitBreaker` is already a predicate. See ADR-018.
 *
 * **Re-asked at the Phase 5 gate, once `openShare` made a fraction assertable, and
 * settled the same way.** The obvious move once a number exists is to bring the boolean
 * back — it should not come back, and the reason it went is untouched. `openShare` lets
 * you assert HOW OFTEN, which is a different question with a different shape than IS IT
 * OPEN NOW; restoring the boolean would be worse than before, since a `breakerOpen: false`
 * sitting beside an `openShare: 0.2` reads as a contradiction rather than as an absence.
 * What is real is the thing underneath the question — with a fraction declared, the
 * caller's error rate has a source `ErrorBreakdown.nodeErrorRate`/`inheritedErrorRate` cannot name on
 * their own, so `ErrorBreakdown.breakerRejectedRate` names it directly, as its own rate
 * rather than a state about a moment. Phase 5 §4 and ADR-018.
 */

/**
 * What a finding is about, tagged with which side of the graph it lives on.
 *
 * A bare id cannot say. `retry.storm` names edges and
 * `solve.did-not-converge` names nodes, and with both flattened into one
 * `string[]` nothing downstream could tell them apart — so "click a finding to
 * select what it names" had to either guess or scan the design for each id.
 * `Selection` is already split by kind for the same reason.
 */
export interface FindingSubject {
  kind: "node" | "edge";
  id: string;
}

/**
 * Three levels of detail, and the surface picks how far to go.
 *
 * `title` names the finding in three or four words — what a collapsed row shows
 * and what someone scanning reads. `message` is the specific claim about this
 * design. `explain` is the paragraph that teaches, shown when the user asks
 * why. `Rule` has carried all three since Phase 0; the solver's findings gained
 * a `title` when the two lists were merged, rather than leaving one side of a
 * shared shape unable to fill it in.
 */
export interface Finding {
  ruleId: string;
  severity: Severity;
  subjects: FindingSubject[];
  title: string;
  message: string;
  explain: string;
}
