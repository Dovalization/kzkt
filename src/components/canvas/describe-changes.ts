import { edgeLabel, nodeLabel } from "./node-label";

import type { Design, ObservedFigures } from "kzkt/design/design";
import type { DesignDiff } from "kzkt/design/diff";
import type { ComponentDefinition } from "kzkt/registry/component";

const observedText = ({ rps, latencyP50Ms: p50Ms, latencyP99Ms: p99Ms }: ObservedFigures): string =>
  [
    ...(rps === undefined ? [] : [`${rps.toString()} rps`]),
    ...(p50Ms === undefined ? [] : [`p50 ${p50Ms.toString()} ms`]),
    ...(p99Ms === undefined ? [] : [`p99 ${p99Ms.toString()} ms`]),
  ].join(", ");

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
  before: Design,
  after: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): string[] => {
  const labelBefore = (id: string) => nodeLabel(id, before, components);
  const labelAfter = (id: string) => nodeLabel(id, after, components);

  // A typed figure loses its source, and the line for the figure says enough.
  const fieldsWithNewValue = new Set([
    ...diff.paramsChanged.map(({ nodeId, key }) => `${nodeId}:${key}`),
    ...diff.replicasChanged.map(({ nodeId }) => `${nodeId}:replicas`),
    ...diff.componentsChanged.map(({ nodeId }) => `${nodeId}:componentId`),
  ]);
  const componentName = (id: string) => components.get(id)?.title ?? id;
  const sourcesChanged = diff.provenanceChanged.filter(
    ({ nodeId, field, to }) => to !== undefined || !fieldsWithNewValue.has(`${nodeId}:${field}`),
  );

  return [
    ...(diff.titleChanged === undefined
      ? []
      : [`renamed “${diff.titleChanged.from}” → “${diff.titleChanged.to}”`]),
    ...diff.nodesAdded.map((id) => `added ${labelAfter(id)}`),
    ...diff.nodesRemoved.map((id) => `removed ${labelBefore(id)}`),
    ...diff.componentsChanged.map(
      ({ nodeId, from, to }) =>
        `${labelAfter(nodeId)} — ${componentName(from)} → ${componentName(to)}`,
    ),
    ...diff.replicasChanged.map(
      ({ nodeId, from, to }) => `${labelAfter(nodeId)} ×${from.toString()} → ×${to.toString()}`,
    ),
    ...diff.observedChanged.map(({ nodeId, to }) =>
      to === undefined
        ? `${labelAfter(nodeId)} — observed figures removed`
        : `${labelAfter(nodeId)} — observed ${observedText(to)}`,
    ),
    ...diff.paramsChanged.map(
      ({ nodeId, key, from, to }) =>
        `${labelAfter(nodeId)} ${key} ${from === undefined ? "default" : String(from)} → ${
          to === undefined ? "default" : String(to)
        }`,
    ),
    ...sourcesChanged.map(({ nodeId, field, from, to }) =>
      to === undefined
        ? `${labelAfter(nodeId)} ${field} — no longer ${String(from)}`
        : `${labelAfter(nodeId)} ${field} — ${to}`,
    ),
    ...diff.edgesAdded.map((id) => `connected ${edgeLabel(id, after, components)}`),
    ...diff.edgesRemoved.map((id) => `disconnected ${edgeLabel(id, before, components)}`),
    ...diff.edgesChanged.map(
      ({ edgeId, patch }) =>
        `${edgeLabel(edgeId, after, components)} — ${Object.keys(patch).join(", ")}`,
    ),
    ...diff.groupsAdded.map((id) => `grouped ${id}`),
    ...diff.groupsRemoved.map((id) => `ungrouped ${id}`),
    ...diff.groupsChanged.map((id) => `regrouped ${id}`),
  ];
};
