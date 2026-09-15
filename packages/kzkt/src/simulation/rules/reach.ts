import { buildDesignIndex } from "../solver/design-index";
import { edgeReach } from "../solver/edge";
import { toActiveSegmentKinds, toWriteSegmentIds } from "../workload";

import type { Design, Edge } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * Which request types reach each edge: some of their requests take it, at any traffic.
 *
 * A walk from the source of each type, over the edges whose `edgeReach` is above zero. That is the
 * solver's own fraction — `carries`, `share` and the misses of a cache — so a rule and the solve
 * cannot disagree about which path a type takes. No rate enters it, so a rule says the same thing
 * at 0× as at 16×: a position of the slider is not a fact about the design.
 *
 * A type parked at a rate of zero reaches nothing, as `toActiveSegmentKinds` decides. An edge that
 * no type reaches is absent from the map.
 */
export const segmentsReachingEdges = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  workload: WorkloadInput,
): ReadonlyMap<string, ReadonlySet<string>> => {
  const designIndex = buildDesignIndex(design, components, toWriteSegmentIds(workload));
  const activeSegmentKinds = toActiveSegmentKinds(workload);
  const outgoingEdges = design.edges.reduce<Map<string, Edge[]>>(
    (bySource, edge) =>
      bySource.set(edge.from.node, [...(bySource.get(edge.from.node) ?? []), edge]),
    new Map(),
  );
  const reaching = new Map<string, Set<string>>();

  workload.segments
    .filter(
      (segment) => activeSegmentKinds.has(segment.id) && designIndex.nodes.has(segment.source),
    )
    .forEach((segment) => {
      const isWriteSegment = designIndex.writeSegmentIds.has(segment.id);
      const visited = new Set([segment.source]);

      const visit = (nodeId: string): void => {
        const source = designIndex.nodes.get(nodeId);

        (outgoingEdges.get(nodeId) ?? []).forEach((edge) => {
          const reach = edgeReach(
            edge,
            segment.id,
            source?.component,
            source?.resolved,
            isWriteSegment,
          );
          if (reach <= 0) return;

          reaching.set(edge.id, (reaching.get(edge.id) ?? new Set()).add(segment.id));
          if (visited.has(edge.to.node)) return;

          visited.add(edge.to.node);
          visit(edge.to.node);
        });
      };

      visit(segment.source);
    });

  return reaching;
};
