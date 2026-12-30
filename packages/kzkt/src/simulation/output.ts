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
import type { LoadStatus, NodeStatus, Unit } from "kzkt/primitives";
import type { Severity } from "kzkt/registry/rule";

/**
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
 */
export const isConverged = (result: { status: SolveStatus }): boolean =>
  result.status === "converged";

/** `calm-or-burst` is the answer of a solve that does not check for a burst: the figures are calm either way. */
export type RetryStormState = "calm" | "fails-in-a-burst" | "retry-storm" | "calm-or-burst";

export interface RetryStorm {
  state: RetryStormState;
  /** The retried call whose tries leave the calm state first. Absent when no call can. */
  edgeId?: string;
  /**
   * The state that the figures do not show. Absent when the design has one state, and when the calm
   * state of a storm did not settle.
   */
  otherState?: { errorRate: number };
}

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
    /** The latency and the errors above are past the break. The traffic is the input and stays exact. Absent means exact. */
    isPastBreak?: true;
  };
  issues: Issue[];
  /** What the retries of the design can do to it. Only `solveWithRetryStorm` sets it. */
  retryStorm?: RetryStorm;
}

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
   */
  latencyP50Ms: number;
  /**
   * Where `latencyP99Ms` went. Sums to `latencyP99Ms`, and taken from the same
   * request class that produced it rather than collapsed separately.
   *
   * Absent only before the first solve, like every other field here.
   */
  latencyP99BreakdownMs?: LatencySplit;
  errorRate: number;
  /**
   * Where `errorRate` came from — this node's own failures against whatever it
   * inherited from what it calls. Absent only before the first solve.
   */
  errorBreakdown?: ErrorBreakdown;
  /** What the load does to the node's own capacity. The rules read it. */
  loadStatus: LoadStatus;
  /** The one word a node shows, everywhere: `toNodeStatus`. */
  status: NodeStatus;

  /**
   * What `utilisation` would be if the key were distributed evenly. Absent
   * unless the component is sharded.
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
   */
  skewPenalty?: number;

  /**
   * The share of reads this cache answers without going downstream. Absent unless
   * the component is a cache.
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
   */
  costUnits: number;

  /**
   * The solver's working, not just its answer. Feeds "why is this 320%?"
   * in the inspector. Absent where the node has no capacity, a client, since
   * there is no utilisation to derive.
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
  /** Its latency and errors are past the break: a surface rounds them and marks them with ≈. Absent means exact. */
  isPastBreak?: true;
  /** The requests per second that reach it are past the break, because retries or refusals feed them. Absent means exact. */
  isRatePastBreak?: true;
  /**
   * A retry storm holds it full, and in the calm state it keeps up: the retries are the cause, and
   * its capacity is not. Only `solveWithRetryStorm` sets it.
   */
  isHeldByStorm?: true;
}

export interface Derivation {
  equation: string;
  /** Named inputs, in the order they appear in the equation. */
  terms: { label: string; value: number; unit?: Unit; fromEdge?: string }[];
  result: number;
  /** Upstream edges contributing load, largest first. Clickable in the UI. */
  contributors?: { edgeId: string; requestClassId?: string; rps: number; sharePct: number }[];
}

/**
 * Why the calls on an edge fail, as shares of the calls. The three add up to the edge's `errorRate`.
 *
 * An attempt that the target fails and that also reaches its timeout counts at the target: a target
 * that sheds answers at once, so the timer does not fire.
 */
export interface EdgeErrorBreakdown {
  /** The circuit breaker refused the call before an attempt was made. */
  breakerRejectedRate: number;
  /** The last attempt failed at the target: its own errors, its shedding and what it inherits. */
  targetFailedRate: number;
  /** The last attempt reached its timeout. */
  timedOutRate: number;
}

/** The working of each figure on an edge, keyed by the figure's field. */
export interface EdgeDerivations {
  baseRps: Derivation;
  amplification: Derivation;
  errorRate: Derivation;
  /** Absent with `callerWaitMs`, on an unawaited async edge. */
  callerWaitP99?: Derivation;
}

export interface EdgeState {
  attemptedRps: number; // includes retries
  baseRps: number; // excludes retries
  /**
   * Per request class. `attemptedRps` and `baseRps` sum to the edge's, `timeoutRate` blends by
   * attempts and `errorRate` by calls.
   */
  byRequestClass?: Record<
    string,
    {
      attemptedRps: number;
      baseRps: number;
      timeoutRate: number;
      errorRate: number;
      errorBreakdown: EdgeErrorBreakdown;
      /**
       * What the caller waits on this edge FOR THIS REQUEST CLASS, and whether this
       * edge is the one it waits on.
       *
       * Absent together, and on the same terms as their headline
       * counterparts: an unawaited async edge is outside the caller's budget,
       * so there is no wait to report rather than a wait of zero.
       */
      waitMs?: { p50: number; p99: number };
      setsCallerWait?: { p50: boolean; p99: boolean };
    }
  >;
  amplification: number; // attempted / base — the retry-storm number
  timeoutRate: number;
  /**
   * The share of the calls on this edge that fail after their retries, with the share that the
   * breaker refuses. It is measured before the fallback: a fallback answers in place of a failed
   * call, and the call still failed. Blended over the request classes by calls.
   */
  errorRate: number;
  errorBreakdown: EdgeErrorBreakdown;
  derivations: EdgeDerivations;
  /**
   * How long the CALLER waits on this edge, per quantile track.
   *
   * Not "how much latency this edge contributes". There is no such number: a
   * node's `callWaitMs` is a `max` over its synchronous children, not a sum,
   * so sibling edges do not decompose additively and any percentage-of-budget
   * reading would be invented. This is the whole wait, for this one edge,
   * as if it were the only child.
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
   * Per track for the same reason `callerWaitMs` is. False for an edge whose
   * reach cannot hold the quantile, and false when the winning wait is zero —
   * there is no critical path through a chain that waits for nothing.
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
  /**
   * The state that the retries of this call can hold, where `solveWithRetryStorm` names it: `storm`
   * where the figures are the storm, `burst` where it takes a burst to start one. Absent elsewhere.
   */
  retryStorm?: "storm" | "burst";
  /** Its latency and errors are past the break: a surface rounds them and marks them with ≈. Absent means exact. */
  isPastBreak?: true;
  /** Its requests per second are past the break, because retries or refusals feed them. Absent means exact. */
  isRatePastBreak?: true;
}

export interface IssueSubject {
  kind: "node" | "edge";
  id: string;
}

/**
 * Three levels of detail, and the surface picks how far to go.
 *
 * `title` names the issue in three or four words — what a collapsed row shows
 * and what someone scanning reads. `message` is the specific claim about this
 * design. `meaning` and `howToFix` teach, under the headings "What it means" and
 * "How to fix it", and show when the user asks why.
 */
export interface Issue {
  ruleId: string;
  severity: Severity;
  subjects: IssueSubject[];
  title: string;
  message: string;
  meaning: string;
  howToFix: string;
  /** The ids of the nodes that fail because of this error and have no error of their own. */
  alsoFailing?: readonly string[];
  /** The level of the rule, where a config file gives the issue another one. */
  ruleSeverity?: Severity;
}
