/**
 * System Design Canvas — core schema
 * v0.1 — draft
 *
 * Four document kinds, all serialisable, all diffable, none containing
 * renderer state:
 *
 *   ComponentDef  what a block IS          (contributed, data-only)
 *   Rule          a static check            (contributed, data-only)
 *   Scenario      a problem + workload      (contributed, data-only)
 *   Scene         the user's design         (authored in the app)
 *
 * The engine ships with none of these hardcoded. Adding "Elasticsearch"
 * or "Design Dropbox" is a pull request against a folder, not a code change.
 */

// ─────────────────────────────────────────────────────────────
// Shared
// ─────────────────────────────────────────────────────────────

export type Unit = "rps" | "ms" | "bytes" | "percent" | "count" | "usd_month";

/**
 * A tiny expression over a node's own params, e.g.
 *   "50000 * params.shardCount"
 *   "params.hitRate > 0 ? 200000 : 0"
 * Evaluated in a sandbox with only { params, replicas, workload } in scope.
 * Deliberately anaemic: no loops, no calls, no property assignment.
 * Contributors should reach for it rarely — most components need plain numbers.
 */
export type Expr = { expr: string };
export type Num = number | Expr;

/**
 * A value that is either uniform across traffic classes, or specified per class.
 *
 * One helper rather than parallel fields, so adding a class never means adding
 * a property. Omitted classes fall back to the uniform value.
 */
export type ByClass<T> = T | { byClass: Record<string, T>; default?: T };

export interface Doc {
  /** e.g. "sdc/component@1" — every file self-identifies for migration. */
  schema: string;
  id: string;
  /** Free-form, for the palette and for attribution. */
  meta?: {
    title?: string;
    author?: string;
    license?: string;
    tags?: string[];
  };
}

// ─────────────────────────────────────────────────────────────
// ComponentDef — "what is a Cache?"
// ─────────────────────────────────────────────────────────────

/**
 * Archetypes are the trick that keeps contributions data-only.
 *
 * The solver knows how to simulate seven things. A contributor adding
 * Memcached, Varnish or a CDN doesn't write behaviour — they pick
 * `cache` and set numbers. This is the single most important constraint
 * in the schema: it's what stops the component format from turning into
 * a programming language.
 *
 * Adding an eighth archetype is an engine change and should be rare.
 */
export type Archetype =
  | "client" // traffic source; has no capacity
  | "proxy" // LB / gateway / WAF / CDN — forwards, cheap, can shed
  | "service" // app server / worker / auth — does work, has concurrency
  | "datastore" // SQL / NoSQL / object store — capacity, optional sharding
  | "cache" // hit rate, TTL, absorbs reads only
  | "queue" // bounded buffer, decouples, produces backpressure
  | "stream"; // pub/sub — fans one message out to N consumers

export interface ComponentDef extends Doc {
  schema: "sdc/component@1";
  /** Stable id used by scenes: "storage.nosql", "cache.redis". */
  id: string;
  name: string;
  archetype: Archetype;
  /** Palette grouping: "Traffic & Edge", "Compute", "Storage", "Messaging". */
  category: string;
  summary: string;

  /**
   * What this component does NOT do. Rendered in the inspector.
   *
   * Stolen shamelessly, because it's the cheapest known defence against
   * plausible-sounding nonsense: "It does NOT help writes" teaches more
   * per word than three paragraphs of what a cache is.
   */
  doesNot?: string[];

  icon?: string;

  /**
   * REQUIRED. Ports are load-bearing UI, not just validation: drag-from-port
   * is the primary way nodes get added, and `accepts` is what filters the
   * insertion menu. A component without ports degrades that menu to the full
   * catalogue.
   */
  ports: { in?: PortSpec[]; out?: PortSpec[] };
  params: ParamSpec[];
  capacity: CapacitySpec;

  /** Rough unit economics, so cost is a first-class output, not an afterthought. */
  cost?: { perReplicaMonth?: Num; perGbMonth?: Num; perMillionReq?: Num };
}

export interface PortSpec {
  key: string;
  label: string;

  /**
   * RANKS, does not forbid.
   *
   * Listed archetypes sort to the top of the insertion menu; everything else
   * is one click away under "show all". Hard-blocking a connection is a gate,
   * and gates contradict the always-simulable principle — let someone wire a
   * cache straight to a load balancer, then have a Rule tell them it's odd.
   * Guidance beats prohibition, and it's also more honest: the tool's opinion
   * about what connects to what is an opinion.
   */
  accepts?: Archetype[];

  /** A component with a required port left unconnected is a lint finding. */
  required?: boolean;
}

// ── Params ────────────────────────────────────────────────────

/**
 * `affects` declares which solver inputs a param feeds. Params that
 * affect nothing are annotation only — still useful (the LLM reads them,
 * the user reasons with them) but they never silently change the numbers.
 * Being explicit here is what keeps the sim honest.
 */
export type SolverField =
  | "rpsPerReplica"
  | "serviceTimeMs"
  | "concurrency"
  | "queueDepth"
  | "errorRate"
  | "hitRate"
  | "shardCount"
  | "keySkew";

interface ParamBase {
  key: string;
  label: string;
  help?: string;
  affects?: SolverField[];
}

export type ParamSpec =
  | (ParamBase & {
      kind: "number";
      unit?: Unit;
      min: number;
      max: number;
      step?: number;
      /** Log scale for things like shard count that span orders of magnitude. */
      scale?: "linear" | "log";
      default: number;
    })
  | (ParamBase & {
      kind: "enum";
      options: { value: string; label: string; help?: string }[];
      default: string;
    })
  | (ParamBase & { kind: "boolean"; default: boolean })
  | (ParamBase & {
      /**
       * Free text. Never touches the solver. This is the "implementation
       * notes" field — the bridge between the deterministic layer and the
       * language layer. The grader reads it; the maths ignores it.
       */
      kind: "text";
      placeholder?: string;
      multiline?: boolean;
    });

// ── Capacity ──────────────────────────────────────────────────

/**
 * How much a number should be trusted.
 *
 * The point of this is less user-facing trust than **contribution review**: a PR
 * containing `rpsPerReplica: 40000` is unreviewable on its own. A tier makes it
 * arguable. Without one you either accept everything and the registry becomes
 * unreliable, or accept nothing and the openness is theatre.
 *
 * A tier is also more honest than a citation alone — someone who has run Redis for
 * five years can tag `rule_of_thumb` truthfully without hunting for a link, and
 * that's worth more than a stale benchmark URL presented authoritatively.
 */
export type ConfidenceTier =
  | "benchmarked" // measured, reproducible, ideally linked
  | "vendor_claim" // the vendor says so
  | "rule_of_thumb" // practitioner experience
  | "estimate"; // someone's best guess, honestly labelled

export interface Cited {
  tier: ConfidenceTier;
  url?: string;
  note?: string;
}

/** All values are per replica. The solver multiplies by `replicas`. */
export interface CapacitySpec {
  /** Throughput ceiling. Omit for `client`. */
  rpsPerReplica?: Num;
  /** Latency when comfortably below saturation. Queueing is derived, not stated. */
  serviceTimeMs?: { p50: Num; p99: Num };
  /** Max in-flight requests. Bounded concurrency is where backpressure comes from. */
  concurrency?: Num;
  /** Bounded queue in front of the component. Overflow → rejection, not infinite wait. */
  queueDepth?: Num;
  /** Utilisation at which it begins shedding rather than queueing (0–1). */
  shedAbove?: Num;
  /** Failure rate under no load at all. Nothing is perfect. */
  baseErrorRate?: Num;

  /**
   * Confidence per capacity field, keyed by field name (`"rpsPerReplica"`, …).
   * Scoped to capacity only — confidence is meaningless for an eviction policy.
   * The registry validator enforces coverage; the type can't.
   */
  confidence?: Record<string, Cited>;

  /** cache archetype only */
  hitRate?: Num;
  /** datastore archetype only */
  sharding?: {
    shardCount: Num;
    strategy: "hash" | "range" | "round_robin" | "geo";
    /**
     * Fraction of traffic landing on the hottest shard beyond an even
     * split (0–1). This is the parameter that makes "just add replicas"
     * visibly fail to fix a skewed key — arguably the single most
     * valuable teaching moment the simulator can produce.
     */
    keySkew?: Num;
  };
}

// ─────────────────────────────────────────────────────────────
// Scene — the user's design
// ─────────────────────────────────────────────────────────────

export interface Scene extends Doc {
  schema: "sdc/scene@1";
  title: string;
  nodes: NodeInstance[];
  edges: Edge[];
  containers?: Container[];
  /**
   * Positions live apart from semantics so a second renderer (isometric
   * pixel grid, dense vector) can keep its own hints without forking the
   * document. Deleting `layout` entirely must leave a valid, simulable scene.
   */
  layout?: Record<string, LayoutHint>;
  /** Set when this scene answers a Scenario. */
  scenarioId?: string;

  /**
   * A new scene is seeded with a single `client` node.
   *
   * Not just convenience: contextual insertion can't place the first node, and
   * `TrafficClass.source` must name one — so a scene with zero nodes cannot
   * carry a workload at all. Seeding is schema-implied.
   */

  /**
   * NOTE: workload deliberately does NOT live here.
   *
   * Diffing two topologies under one workload, and one topology under two
   * workloads, are both first-class operations. If the workload is embedded
   * in the scene, each requires surgery. It's a separate pinned input to
   * `solve()` instead — see SolveInput.
   */
}

export interface NodeInstance {
  id: string;
  /** ComponentDef.id */
  component: string;
  label?: string;
  replicas: number;

  /**
   * SPARSE — only what the user actually touched. Absent keys resolve to the
   * ComponentDef default at solve time, they are not written in.
   *
   * Three things fall out of this:
   *  - defaults improve retroactively; dense scenes freeze whatever the
   *    default was the day they were drawn
   *  - SceneDiff stays readable, instead of noisy with untouched values
   *  - `default` vs `stated` provenance is free, as absence vs presence
   *
   * Cost: a scene is not self-contained — it needs the registry to be
   * interpretable, which is why SolveInput pins `registryVersion`. A
   * self-contained scene is an export format, not the storage format.
   */
  params?: Record<string, number | string | boolean>;

  /**
   * Sparse sidecar, and deliberately NOT implemented yet.
   *
   * `default` and `stated` are already encoded by absence/presence above, so
   * the only states needing storage are the ones that arrive from outside —
   * and import is post-v1. Adding this later is purely additive: a new
   * optional field, no change to value shape.
   *
   * Resolution order: absent from params → default. In params, not here →
   * stated. Here → whatever this says.
   */
  provenance?: Record<
    string,
    {
      /** `derived` = back-computed by the tool (e.g. rpsPerReplica from an
       *  observed p99). Calling that `measured` would be a lie. */
      source: "measured" | "derived";
      /** A number imported three months ago is not one from this morning.
       *  Lets the UI grey out stale values instead of overstating them. */
      at?: string;
    }
  >;
  /**
   * Ownership. Not used by the solver — but a graph that knows which team
   * owns which service can answer questions no other tool can:
   * bus factor, unowned services, boundaries that cut across teams.
   * Cheap to carry now, expensive to retrofit.
   */
  owners?: string[];
}

export interface Edge {
  id: string;
  from: { node: string; port?: string };
  to: { node: string; port?: string };

  /** async edges don't contribute to the caller's latency budget. */
  mode: "sync" | "async";

  /**
   * Which traffic classes traverse this edge. Omit for all of them.
   * Class ids are declared in WorkloadSpec.classes — an open set, not an enum.
   */
  carries?: string[];

  /**
   * Downstream calls per inbound request. 1 = pass-through, 150 = fan-out.
   * Per-class because this is exactly where classes diverge: a timeline write
   * fans out to every follower; the read of the same data does not.
   */
  fanout: ByClass<Num>;

  /** Fraction of the caller's traffic on this path, when a node branches. */
  share?: ByClass<Num>;

  // ── The failure model. This is the depth. ──
  timeoutMs?: ByClass<Num>;
  /** Per-class because reads are safe to retry and writes usually aren't. */
  retry?: ByClass<RetryPolicy>;
  /** Lives on the caller side, as it does in reality. */
  circuitBreaker?: {
    errorThreshold: number;
    openMs: number;
    halfOpenProbes?: number;
  };
  /** Caller degrades instead of failing when the callee is down. */
  fallback?: "none" | "stale_cache" | "default_value" | "shed";

  label?: string;

  /** Same sparse convention as NodeInstance — edge timeouts and retries are
   *  just as defaulted as node params. Deferred alongside it. */
  provenance?: NodeInstance["provenance"];
}

export interface RetryPolicy {
  attempts: number;
  backoff?: "none" | "fixed" | "exponential";
  jitter?: boolean;
  /** Retry budget as a fraction of base load — the actual fix for storms. */
  budget?: number;
}

export interface Container {
  id: string;
  label: string;
  /**
   * Typed, deliberately. An untyped group is a rectangle; a typed one
   * lets you ask "what fails together", "what crosses a trust boundary",
   * "which team owns this". Half the interesting checks need this field.
   */
  kind: "deployment" | "trust_zone" | "ownership" | "logical";
  children: string[];
  parent?: string;
}

export interface LayoutHint {
  x: number;
  y: number;
  /** Renderer-specific extras (grid cell, sprite variant, collapsed state). */
  [k: string]: unknown;
}

// ─────────────────────────────────────────────────────────────
// Workload & Scenario
// ─────────────────────────────────────────────────────────────

export interface WorkloadSpec {
  /**
   * Headline user-facing traffic figure. The traffic slider multiplies this,
   * so share-based classes scale with it and absolute ones don't — which is
   * the correct behaviour: turning up user traffic doesn't speed up your
   * nightly batch job.
   */
  rps: Num;

  /**
   * Traffic classes. An open set, not an enum — a scenario declares whatever
   * it needs. Two (read/write) covers most cases; the point is that a third
   * doesn't require a schema change.
   */
  classes: TrafficClass[];

  /** Named presets the user can flip between. */
  profiles?: { id: string; label: string; rps: Num; classes?: Partial<TrafficClass>[] }[];
}

export interface TrafficClass {
  id: string;
  label: string;

  /**
   * Where this class ENTERS the graph — any node, not just the front door.
   *
   * This is the part that's easy to miss: batch and analytics traffic almost
   * never arrives via the client. It comes from a scheduler, a worker, a
   * replication process. If load could only enter at a single entry point,
   * you couldn't express the most common third class even after adding it.
   */
  source: string;

  /**
   * A share of `rps` (scales with the traffic slider) or an absolute rate
   * (independent of it). User read/write splits are shares; batch is absolute.
   */
  rate: { share: number } | { rps: Num };

  payloadBytes?: Num;
  /** Legend colour on the canvas. */
  color?: string;
}

export interface Scenario extends Doc {
  schema: "sdc/scenario@1";
  title: string;
  difficulty: "easy" | "medium" | "hard";
  brief: string;
  requirements: string[];
  workload: WorkloadSpec;
  slos: Slo[];

  /**
   * The guided path: what should break, in what order, and what fixes it.
   * Lets a scenario teach without the engine hardcoding a curriculum —
   * and gives practice mode something to grade against that isn't vibes.
   */
  beats?: TeachingBeat[];

  /** Extra criteria for the language layer, beyond what rules can check. */
  rubric?: { id: string; weight: number; criterion: string }[];
}

export interface Slo {
  metric: "p95" | "p99" | "availability" | "errorRate" | "costMonthly";
  op: "<=" | ">=";
  value: number;
  unit: Unit;
}

export interface TeachingBeat {
  id: string;
  /** Condition that triggers the beat, e.g. traffic ≥ 4x. */
  at: { trafficFactor?: number; afterBeat?: string };
  /** What the solver is expected to show. */
  expect: string;
  /** The lesson. Shown after the fact in practice mode, never before. */
  lesson: string;
  /** Component ids or rule ids that resolve it. */
  resolvedBy?: string[];
}

// ─────────────────────────────────────────────────────────────
// Rule — the linter, as data
// ─────────────────────────────────────────────────────────────

export interface Rule extends Doc {
  schema: "sdc/rule@1";
  severity: "info" | "warn" | "error";
  title: string;
  /** Shown when the user asks why. Should teach, not scold. */
  explain: string;
  message: string;
  match: Matcher;
  /** Suppress when another rule already fired — avoids nagging pile-ups. */
  supersededBy?: string[];
}

/**
 * A small declarative graph-pattern language. Deliberately weak: if a
 * check can't be expressed here it probably belongs in the solver as a
 * derived metric, not in a rule.
 */
export type Matcher =
  | { kind: "node"; where: NodePredicate }
  | { kind: "edge"; where: EdgePredicate }
  | { kind: "path"; steps: (NodePredicate | EdgePredicate)[] }
  | { kind: "all"; of: Matcher[] }
  | { kind: "any"; of: Matcher[] }
  | { kind: "none"; of: Matcher };

export interface NodePredicate {
  node: {
    archetype?: Archetype | Archetype[];
    component?: string | string[];
    replicas?: Cmp;
    params?: Record<string, Cmp | string | boolean>;
    /** Derived from the last solve — lets rules reason about simulated state. */
    utilisation?: Cmp;
    inContainer?: { kind: Container["kind"] };
  };
}

export interface EdgePredicate {
  edge: {
    mode?: Edge["mode"];
    /** Matches if the edge carries any of these classes. */
    carries?: string | string[];
    fanout?: Cmp;
    hasRetry?: boolean;
    hasTimeout?: boolean;
    hasCircuitBreaker?: boolean;
    crossesContainer?: Container["kind"];
  };
}

export type Cmp = number | { gt?: number; gte?: number; lt?: number; lte?: number; eq?: number };

// ─────────────────────────────────────────────────────────────
// Solver output — derived, never persisted
// ─────────────────────────────────────────────────────────────

/**
 * `solve` MUST be pure: same input, same output, no ambient state, no clock,
 * no RNG (seed it if you need jitter).
 *
 * Purity is what makes run history cheap — you store scenes, never results,
 * and re-derive on demand. It's also what makes diff meaningful: any
 * difference in output is attributable to a difference in input.
 *
 * `registryVersion` is pinned because a contributor editing cache.yaml would
 * otherwise silently rewrite your recorded past.
 */
export interface SolveInput {
  scene: Scene;
  workload: WorkloadSpec;
  registryVersion: string;
  /** Traffic slider. Multiplies workload.rps. */
  trafficFactor?: number;
}

export interface SolveResult {
  converged: boolean;
  iterations: number;
  /**
   * Non-convergence is not an error — it IS the retry storm.
   * Surface it as a finding, not a stack trace.
   */
  divergence?: { nodeId: string; amplification: number };
  nodes: Record<string, NodeState>;
  edges: Record<string, EdgeState>;
  system: {
    totalRps: number;
    p50: number;
    p95: number;
    p99: number;
    errorRate: number;
    availability: number;
    costMonthly?: number;
    sloResults: { slo: Slo; pass: boolean; actual: number }[];
  };
  findings: Finding[];
}

export interface NodeState {
  /** Totals across all classes. */
  offeredRps: number;
  servedRps: number;
  /**
   * The breakdown. This is what the vector buys beyond extensibility:
   * "at 320%, of which 78% is analytics reads" is a finding that points at a
   * fix. A scalar can never produce it.
   */
  byClass?: Record<string, { offeredRps: number; servedRps: number; errorRate: number }>;
  utilisation: number; // >1 means saturated
  queueDepth: number;
  latencyMs: number;
  errorRate: number;
  status: "idle" | "healthy" | "queueing" | "saturated" | "shedding" | "down";
  hottestShardUtilisation?: number;

  /**
   * The solver's working, not just its answer. Feeds "why is this 320%?"
   * in the inspector.
   *
   * Emit this from day one. Retrofitting means re-running instrumented,
   * and by then the solver has grown enough branches that the trace and
   * the computation drift apart.
   */
  trace?: Derivation;
}

export interface Derivation {
  /** e.g. "utilisation = offered / (replicas × rpsPerReplica)" */
  formula: string;
  /** Named inputs, in the order they appear in the formula. */
  terms: { label: string; value: number; unit?: Unit; fromEdge?: string }[];
  result: number;
  /** Upstream edges contributing load, largest first. Clickable in the UI. */
  contributors?: { edgeId: string; classId?: string; rps: number; sharePct: number }[];
}

export interface EdgeState {
  attemptedRps: number; // includes retries
  baseRps: number; // excludes retries
  byClass?: Record<string, { attemptedRps: number; baseRps: number }>;
  amplification: number; // attempted / base — the retry-storm number
  timeoutRate: number;
  breakerOpen: boolean;
}

export interface Finding {
  ruleId: string;
  severity: Rule["severity"];
  subjects: string[];
  message: string;
  explain: string;
}

// ─────────────────────────────────────────────────────────────
// History — undo, diff and run history are one mechanism
// ─────────────────────────────────────────────────────────────

/**
 * Every mutation is a serialisable command. This is the decision that makes
 * three separately-scoped features fall out of one implementation:
 *
 *   undo/redo   walk the log
 *   diff        compare the scene at any two points in the log
 *   run history re-solve an earlier snapshot (solve is pure, so this is exact)
 *
 * Built the usual way — an ad-hoc stack of inverse operations — you get undo,
 * and then rebuild the machinery twice.
 */
export type Command =
  | { op: "addNode"; node: NodeInstance; layout?: LayoutHint }
  | { op: "removeNode"; nodeId: string }
  | { op: "setParam"; nodeId: string; key: string; value: number | string | boolean }
  | { op: "setReplicas"; nodeId: string; replicas: number }
  | { op: "addEdge"; edge: Edge }
  | { op: "removeEdge"; edgeId: string }
  | { op: "patchEdge"; edgeId: string; patch: Partial<Edge> }
  | { op: "setContainer"; container: Container }
  | { op: "move"; nodeId: string; to: LayoutHint }
  | { op: "batch"; label: string; commands: Command[] };

export interface HistoryEntry {
  seq: number;
  at: string;
  command: Command;
  /** Human label for the history rail: "added cache", "scaled DB to 9". */
  label: string;
  /** Full scene every N commands, so replay stays cheap on long sessions. */
  snapshot?: Scene;
}

/** Semantic, not textual — a YAML diff is useless for comparing topologies. */
export interface SceneDiff {
  nodesAdded: string[];
  nodesRemoved: string[];
  paramsChanged: { nodeId: string; key: string; from: unknown; to: unknown }[];
  replicasChanged: { nodeId: string; from: number; to: number }[];
  edgesAdded: string[];
  edgesRemoved: string[];
  edgesChanged: { edgeId: string; patch: Partial<Edge> }[];
  /** Both sides solved under one pinned workload. This is the payoff. */
  impact?: {
    workload: WorkloadSpec;
    before: SolveResult["system"];
    after: SolveResult["system"];
  };
}

// ─────────────────────────────────────────────────────────────
// Export & content addressing
// ─────────────────────────────────────────────────────────────

/**
 * Storage is sparse and needs the registry. A share link is an EXPORT, so it
 * dense-resolves: the capacity actually used is embedded, and the link
 * reproduces forever with no infrastructure.
 *
 * The alternative — hosting every past registry version — is a permanent
 * operational burden for a benefit recipients don't want. If I open your link,
 * I want to see what you saw.
 */
export interface ShareBundle {
  schema: "sdc/share@1";
  scene: Scene;
  workload: WorkloadSpec;
  /** Only the components this scene actually uses. Hundreds of bytes. */
  registrySnapshot: Record<
    string,
    Pick<ComponentDef, "id" | "name" | "archetype" | "capacity" | "params">
  >;
  contentHash: string;
  createdAt: string;
}

/**
 * Content address over the CANONICAL SEMANTIC FORM — sorted keys, normalised
 * numbers, `layout` excluded. Nudging a node 4px must not change a design's
 * identity: rearranging isn't redesigning.
 *
 * Four uses, from one canonicalisation:
 *  - SceneDiff compares this exact form, so equal hashes ⇒ empty diff
 *  - solve() is pure, so hash(scene ⊕ workload ⊕ registry) is its cache key,
 *    and semantically identical history entries collapse by themselves
 *  - share links get integrity-checked, turning a URL mangled by a mail client
 *    into "this link is damaged" rather than a subtly wrong scene
 *  - a short prefix is quotable: "design a3f9c2" in a PR or an ADR
 *
 * Two limits, both accepted:
 *  - node ids are included, so regenerating ids changes the hash even when the
 *    design is identical. Id-independent hashing is graph isomorphism.
 *  - NOT A SECRET. Recomputable by anyone from public content. It's an
 *    identifier, never a capability — don't let a long URL imply access control.
 */
export interface ContentHashInput {
  nodes: NodeInstance[];
  edges: Edge[];
  containers?: Container[];
  workload: WorkloadSpec;
  /** Included: same topology + different resolved defaults IS a different artifact. */
  registrySnapshot: ShareBundle["registrySnapshot"];
  // layout deliberately absent
}

/** A recipient's copy stays pinned to the sender's defaults until they say otherwise. */
export interface RegistryBinding {
  mode: "pinned" | "current";
  /** Present while pinned. Detaching is an explicit user action, never silent. */
  snapshot?: ShareBundle["registrySnapshot"];
  pinnedAt?: string;
}
