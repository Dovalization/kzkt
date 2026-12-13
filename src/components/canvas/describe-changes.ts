import { edgeLabel, nodeLabel } from "./node-label";

import type { Design, NodeInstance, ObservedFigures } from "kzkt/design/design";
import type { DesignDiff } from "kzkt/design/diff";
import type { ComponentDefinition } from "kzkt/registry/component";

const observedText = ({ rps, latencyP50Ms: p50Ms, latencyP99Ms: p99Ms }: ObservedFigures): string =>
  [
    ...(rps === undefined ? [] : [`${rps.toString()} rps`]),
    ...(p50Ms === undefined ? [] : [`p50 ${p50Ms.toString()} ms`]),
    ...(p99Ms === undefined ? [] : [`p99 ${p99Ms.toString()} ms`]),
  ].join(", ");

const formatRateLimit = (rateLimitRps: NodeInstance["rateLimitRps"]): string => {
  if (rateLimitRps === undefined) return "none";
  if (typeof rateLimitRps === "number") return `${rateLimitRps.toString()}/s`;
  return "per request class";
};

/**
 * What changed between two designs, as lines somebody can read.
 *
 * **All that is left of a file called `design-diff`, and the rest went with
 * the strip.** That file was a popover comparing a PINNED point in the command
 * log against the current design, mounted by the edit strip and by nothing
 * else. Phase 38.5
 * retired both: the panel follows git's model now, where the things worth
 * comparing are commits and the working tree, not individual keystrokes. The
 * commands survive as the undo and redo mechanism — invariant 8 — they are
 * simply not a surface. Phase 38.5
 *
 * A plain module rather than a component, which is what it always was: no
 * React, no hooks, no store. `commit-log.tsx` is the caller.
 *
 * Node ids are useless on their own — "4badaa52 ×3 → ×8" names nothing — so
 * every line resolves through `nodeLabel`, and against the side the node
 * actually exists on: a removed node is not in the current design, and looking
 * it up there would print a truncated id for the one case the line is about.
 */
export const describeChanges = (
  diff: DesignDiff,
  beforeDesign: Design,
  afterDesign: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): string[] => {
  const labelBefore = (id: string) => nodeLabel(id, beforeDesign, components);
  const labelAfter = (id: string) => nodeLabel(id, afterDesign, components);

  // A typed figure loses its source, and the line for the figure says enough.
  const fieldsWithNewValue = new Set([
    ...diff.paramsChanged.map(({ nodeId, key }) => `${nodeId}:${key}`),
    ...diff.replicasChanged.map(({ nodeId }) => `${nodeId}:replicas`),
    ...diff.componentsChanged.map(({ nodeId }) => `${nodeId}:componentId`),
    ...diff.rateLimitChanged.map(({ nodeId }) => `${nodeId}:rateLimitRps`),
  ]);
  const componentName = (id: string) => components.get(id)?.title ?? id;
  const sourcesChanged = diff.provenanceChanged.filter(
    ({ nodeId, field, after }) =>
      after !== undefined || !fieldsWithNewValue.has(`${nodeId}:${field}`),
  );

  return [
    ...(diff.titleChanged === undefined
      ? []
      : [`renamed “${diff.titleChanged.before}” → “${diff.titleChanged.after}”`]),
    ...diff.nodesAdded.map((id) => `added ${labelAfter(id)}`),
    ...diff.nodesRemoved.map((id) => `removed ${labelBefore(id)}`),
    ...diff.componentsChanged.map(
      ({ nodeId, before, after }) =>
        `${labelAfter(nodeId)} — ${componentName(before)} → ${componentName(after)}`,
    ),
    ...diff.replicasChanged.map(
      ({ nodeId, before, after }) =>
        `${labelAfter(nodeId)} ×${before.toString()} → ×${after.toString()}`,
    ),
    ...diff.rateLimitChanged.map(
      ({ nodeId, before, after }) =>
        `${labelAfter(nodeId)} rate limit ${formatRateLimit(before)} → ${formatRateLimit(after)}`,
    ),
    ...diff.observedChanged.map(({ nodeId, after }) =>
      after === undefined
        ? `${labelAfter(nodeId)} — observed figures removed`
        : `${labelAfter(nodeId)} — observed ${observedText(after)}`,
    ),
    ...diff.paramsChanged.map(
      ({ nodeId, key, before, after }) =>
        `${labelAfter(nodeId)} ${key} ${before === undefined ? "default" : String(before)} → ${
          after === undefined ? "default" : String(after)
        }`,
    ),
    ...sourcesChanged.map(({ nodeId, field, before, after }) =>
      after === undefined
        ? `${labelAfter(nodeId)} ${field} — no longer ${String(before)}`
        : `${labelAfter(nodeId)} ${field} — ${after}`,
    ),
    ...diff.edgesAdded.map((id) => `connected ${edgeLabel(id, afterDesign, components)}`),
    ...diff.edgesRemoved.map((id) => `disconnected ${edgeLabel(id, beforeDesign, components)}`),
    ...diff.edgesChanged.map(
      ({ edgeId, patch }) =>
        `${edgeLabel(edgeId, afterDesign, components)} — ${Object.keys(patch).join(", ")}`,
    ),
    ...diff.groupsAdded.map((id) => `grouped ${id}`),
    ...diff.groupsRemoved.map((id) => `ungrouped ${id}`),
    ...diff.groupsChanged.map((id) => `regrouped ${id}`),
  ];
};
