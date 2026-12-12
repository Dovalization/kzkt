import type { Design } from "./design";
import type { Provenance } from "kzkt/primitives";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * What the source measured about a node, beside what the registry assumed.
 *
 * Both pairs, because the point is the comparison. A `serviceTimeMs` in the
 * registry is a `rule-of-thumb` for a generic component; a trace states what
 * one instance of the real thing actually took, and the distance between them
 * is the only honest basis for a claim about somebody's own system.
 *
 * The measured half is now WRITTEN onto the node as well as reported, so this
 * is a record of what the import did rather than an offer. It still earns its
 * place: the assumed half is the only thing that tells a user whether the
 * registry was close, and `requestCount` is the only thing that says why a tail was
 * sometimes withheld — a p99 from too few requests is the sample's maximum, and
 * `import-traces.ts` declines to write one.
 */
export interface NodeServiceTimeComparison {
  nodeId: string;
  label: string;
  requestCount: number;
  measured: { serviceTimeP50Ms: number; serviceTimeP99Ms: number };
  assumed: { serviceTimeP50Ms: number; serviceTimeP99Ms: number };
  /**
   * The name of the span that sets the measured p99. The import leaves a stream
   * out only when the spans prove it, so a stream that they do not prove shows
   * here, and a user can correct the figure.
   */
  p99Operation: string;
}

/**
 * What an import chose because its input did not state it, read from the marks
 * of the design and of the workload. So the preview cannot disagree with the
 * inspector. ADR-040
 */
export interface AssumedSummary {
  componentCount: number;
  modeCount: number;
  /** An edge with a mark on its `from`: a broker edge has one on each end. */
  directionCount: number;
  /** The nodes where the import chose to let the client enter. */
  entryNodeIds: string[];
  /** The rate, when the import chose it. */
  rps?: number;
}

export const summariseAssumed = (design: Design, workload?: WorkloadInput): AssumedSummary => {
  const isAssumed = (provenance: Provenance | undefined, field: string): boolean =>
    provenance?.[field]?.source === "assumed";

  return {
    componentCount: design.nodes.filter((node) => isAssumed(node.provenance, "componentId")).length,
    modeCount: design.edges.filter((edge) => isAssumed(edge.provenance, "mode")).length,
    directionCount: design.edges.filter((edge) => isAssumed(edge.provenance, "from")).length,
    entryNodeIds: design.edges
      .filter((edge) => isAssumed(edge.provenance, "to") && !isAssumed(edge.provenance, "from"))
      .map((edge) => edge.to.nodeId),
    ...(workload && isAssumed(workload.provenance, "rps") ? { rps: workload.rps } : {}),
  };
};

/**
 * Something in the source that the import left out, and why. The preview groups
 * the entries by `reason`, so an importer uses one sentence for one cause.
 */
export interface Skipped {
  /** What the source calls it: `kind/name` in a manifest, a system or a service in a trace. */
  label: string;
  reason: string;
}

/**
 * What importing a source document produced: a design, and what could not be
 * placed on it.
 *
 * One type for both importers because the form treats them identically —
 * preview the design, list what was left out, confirm. What a `skipped` entry
 * says differs by source and each importer documents its own: Kubernetes names
 * a workload it recognised but could not map, OTel a system value it did not
 * know.
 *
 * It was `ImportedDesign`, which named the wrong thing: this is not a design,
 * it is a result carrying one, and every reader already reached through
 * `.design` to get at what that name promised.
 */
export interface ImportResult {
  design: Design;
  /**
   * The traffic that goes with the design, when the import can give one: a rate
   * that it assumed or measured. Absent, the caller attaches the default.
   */
  workload?: WorkloadInput;
  /**
   * What the rate of the workload rests on, when the import measured it: how
   * many requests entered which node, in how much time. The preview states it,
   * because a rate from 30 seconds of spans is a different claim from a rate
   * from a day.
   */
  measuredRate?: { rps: number; requestCount: number; windowMs: number; entryLabel: string };
  /** Named once each, however many times the source mentioned them. */
  skipped: Skipped[];
  /**
   * Empty when the source carried no timings — a Kubernetes manifest never
   * does, and a trace export missing its timestamps is a trace this cannot
   * time. Reported rather than applied: see `otel-import/timing.ts` for why a
   * measured pair has nowhere to go on a node yet.
   */
  serviceTimes: NodeServiceTimeComparison[];
  /**
   * Each service that is on the board with no measured service time, and each
   * span that a measured service did not count. Empty for a source with no
   * timings.
   */
  untimed: Skipped[];
}
