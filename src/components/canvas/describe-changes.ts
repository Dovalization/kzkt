import { getIgnoredTitle } from "kzkt/cli/design-ignores";
import {
  getEdgeDisplayName,
  getNodeDisplayName,
  type RequestClassTitle,
} from "kzkt/design/display-name";

import type { Design, IgnoreEntry, NodeInstance, ObservedFigures } from "kzkt/design/design";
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
  if (typeof rateLimitRps === "number") return `${rateLimitRps.toString()} rps`;
  return "per request";
};

/** `assumed` in a file is the import's figure, and a line of history says so. */
const getSourceWords = (source: string): string =>
  source === "assumed" ? "inferred by the import" : source;

/**
 * What changed between two designs, as lines somebody can read. A plain module: no React, no hooks, no
 * store. `commit-log.tsx` is the caller.
 *
 * Node ids are useless on their own, so every line resolves through `getNodeDisplayName`, and against the side
 * the node actually exists on: a removed node is not in the current design, and looking it up there
 * would print a truncated id for the one case the line is about.
 */
export const describeChanges = (
  diff: DesignDiff,
  beforeDesign: Design,
  afterDesign: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  requestClasses: readonly RequestClassTitle[],
): string[] => {
  const labelBefore = (id: string) => getNodeDisplayName(id, beforeDesign, components);
  const labelAfter = (id: string) => getNodeDisplayName(id, afterDesign, components);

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

  const describeIgnore = (design: Design, { rule, at }: IgnoreEntry): string => {
    const title = getIgnoredTitle(rule);
    if (at === undefined) return title;
    const isEdge = design.edges.some(({ id }) => id === at);
    const place = isEdge
      ? getEdgeDisplayName(at, design, components, requestClasses)
      : getNodeDisplayName(at, design, components);
    return `${title} for ${place}`;
  };

  return [
    ...diff.ignoresAdded.map((entry) => `ignored ${describeIgnore(afterDesign, entry)}`),
    ...diff.ignoresRemoved.map(
      (entry) => `stopped ignoring ${describeIgnore(beforeDesign, entry)}`,
    ),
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
    ...diff.notesChanged.map(({ nodeId, before, after }) => {
      const change = before === undefined ? "added" : after === undefined ? "cleared" : "changed";
      return `${labelAfter(nodeId)} — notes ${change}`;
    }),
    ...diff.paramsChanged.map(
      ({ nodeId, key, before, after }) =>
        `${labelAfter(nodeId)} ${key} ${before === undefined ? "default" : String(before)} → ${
          after === undefined ? "default" : String(after)
        }`,
    ),
    ...sourcesChanged.map(({ nodeId, field, before, after }) => {
      const words =
        after === undefined ? `no longer ${getSourceWords(String(before))}` : getSourceWords(after);
      return `${labelAfter(nodeId)} ${field}: ${words}`;
    }),
    ...diff.edgesAdded.map(
      (id) => `connected ${getEdgeDisplayName(id, afterDesign, components, requestClasses)}`,
    ),
    ...diff.edgesRemoved.map(
      (id) => `disconnected ${getEdgeDisplayName(id, beforeDesign, components, requestClasses)}`,
    ),
    ...diff.edgesChanged.map(
      ({ edgeId, patch }) =>
        `${getEdgeDisplayName(edgeId, afterDesign, components, requestClasses)} — ${Object.keys(patch).join(", ")}`,
    ),
    ...diff.groupsAdded.map((id) => `grouped ${id}`),
    ...diff.groupsRemoved.map((id) => `ungrouped ${id}`),
    ...diff.groupsChanged.map((id) => `regrouped ${id}`),
  ];
};
