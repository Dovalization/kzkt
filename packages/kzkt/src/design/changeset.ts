import { diffDesigns } from "./diff";
import { getEdge, getGroup, getNode } from "./lookup";

import type { Design } from "./design";
import type { DesignDiff } from "./diff";
import type { LabelledCommand } from "./history";

/**
 * What one side DID, as commands — a diff read as edits rather than as a
 * difference.
 *
 * **Only possible because a merge base exists.** `diffDesigns` compares two
 * documents and cannot say who moved; with a common ancestor there are two
 * diffs, `base → mine` and `base → theirs`, and each of those is a changeset
 * somebody made. Phase 39 was scoped when the working copy's history was
 * snapshots and a push minted new shas, so the two lines shared no commit by
 * construction and this module could not exist. Phase 39.5 made the working
 * copy a clone. Phase 39
 *
 * **Commands rather than a document splice** (invariant 8): the result goes
 * through `applyCommand`, so the integrity rules run, a merge is undoable, and
 * it reaches the timeline as edits rather than as an arrival.
 *
 * The diff says WHICH elements moved and the documents say what they became —
 * `nodesAdded` carries ids, so the node itself is read out of `afterDesign`.
 *
 * Nothing here is a text merge. A design file is `toCanonicalDesignForm` rendered
 * by a writer and has no reader who could resolve a conflict marker; markers
 * would also stop it parsing, so the file would cease to be a design in order
 * to describe a disagreement about itself.
 */

/**
 * What to call a node, on the side it exists.
 *
 * **Supplied rather than derived, because the good answer needs the registry.**
 * A node is unlabelled until somebody renames one, so the honest name most of
 * the time is what the registry calls its component — and the engine takes
 * definitions as arguments rather than loading them, the same rule `solve` and
 * `buildRuleContext` follow. The default here is the last resort on its own, which
 * a caller with a registry should replace: found by watching a replayed edit
 * reach the commit-message draft as `01e4c4a3-3baf-478e-… ×4 → ×7`, which names
 * nothing a user can find on the board.
 */
export type NodeLabelLookup = (nodeId: string, design: Design) => string;

const getLabelOrId: NodeLabelLookup = (nodeId, design) => getNode(design, nodeId)?.label ?? nodeId;

const formatStated = (value: unknown): string => (value === undefined ? "default" : String(value));

/**
 * The order is the whole subtlety, and each step earns its place:
 *
 * - **Edges before nodes, among the removals.** `removeNode` cascades — it
 *   takes the edges that referred to the node — so a node removed first leaves
 *   the explicit `removeEdge` behind it with nothing to remove.
 * - **Nodes before everything that names one.** `addEdge` and `setGroup` both
 *   refuse a reference the design does not hold.
 * - **`index` is never carried.** Array position is not semantic
 *   (`toCanonicalDesignForm` sorts), and a position from `afterDesign` means nothing in
 *   the document this replays onto.
 */
export const toChangeset = (
  base: Design,
  afterDesign: Design,
  nodeLabel: NodeLabelLookup = getLabelOrId,
): LabelledCommand[] => {
  const diff = diffDesigns(base, afterDesign);

  const formatEdgeName = (design: Design, edgeId: string): string => {
    const edge = getEdge(design, edgeId);
    if (!edge) return edgeId;
    return `${nodeLabel(edge.from.nodeId, design)} → ${nodeLabel(edge.to.nodeId, design)}`;
  };

  const removals: LabelledCommand[] = [
    ...diff.edgesRemoved.map((edgeId) => ({
      command: { op: "removeEdge" as const, edgeId },
      label: `disconnected ${formatEdgeName(base, edgeId)}`,
    })),
    ...diff.nodesRemoved.map((nodeId) => ({
      command: { op: "removeNode" as const, nodeId },
      label: `removed ${nodeLabel(nodeId, base)}`,
    })),
    ...diff.groupsRemoved.map((groupId) => ({
      command: { op: "removeGroup" as const, groupId },
      label: `ungrouped ${groupId}`,
    })),
  ];

  const additions: LabelledCommand[] = diff.nodesAdded.flatMap((nodeId) => {
    const node = getNode(afterDesign, nodeId);
    if (!node) return [];

    const layout = afterDesign.layout?.[nodeId];
    return [
      {
        command: { op: "addNode" as const, node, ...(layout ? { layout } : {}) },
        label: `added ${nodeLabel(nodeId, afterDesign)}`,
      },
    ];
  });

  const settings: LabelledCommand[] = [
    ...diff.componentsChanged.map(({ nodeId, before, after }) => ({
      command: { op: "setComponent" as const, nodeId, component: after },
      label: `${nodeLabel(nodeId, afterDesign)} — ${before} → ${after}`,
    })),
    ...diff.replicasChanged.map(({ nodeId, before, after }) => ({
      command: { op: "setReplicas" as const, nodeId, replicas: after },
      label: `${nodeLabel(nodeId, afterDesign)} ×${before.toString()} → ×${after.toString()}`,
    })),
    ...diff.paramsChanged.map(({ nodeId, key, before, after }) => ({
      command:
        after === undefined
          ? ({ op: "unsetParam", nodeId, key } as const)
          : // The diff's own value, which came out of a sparse `params` record
            // and so is already one of the three a param can hold.
            ({ op: "setParam", nodeId, key, value: after as number | string | boolean } as const),
      label: `${nodeLabel(nodeId, afterDesign)} ${key} ${formatStated(before)} → ${formatStated(after)}`,
    })),
    ...diff.labelsChanged.map(({ nodeId, before, after }) => ({
      command:
        after === undefined
          ? ({ op: "unsetNodeLabel", nodeId } as const)
          : ({ op: "setNodeLabel", nodeId, label: after } as const),
      // `nodeLabel` reads `afterDesign`, which already holds the new name, so a rename
      // would otherwise read "Mobile → Mobile". The id is what both sides agree
      // on and what the user has to reconcile the two halves by.
      label:
        after === undefined
          ? `${nodeId} — name cleared`
          : `${nodeId} — named ${after}${before === undefined ? "" : `, was ${before}`}`,
    })),
    ...diff.ownersChanged.map(({ nodeId, after }) => ({
      command:
        after === undefined
          ? ({ op: "unsetNodeOwners", nodeId } as const)
          : ({ op: "setNodeOwners", nodeId, owners: after } as const),
      label:
        after === undefined
          ? `${nodeLabel(nodeId, afterDesign)} — owners from its group`
          : `${nodeLabel(nodeId, afterDesign)} — owned by ${after.join(", ")}`,
    })),
    ...diff.autoscaleChanged.map(({ nodeId, before, after }) => ({
      command:
        after === undefined
          ? ({ op: "unsetAutoscale", nodeId } as const)
          : ({ op: "setAutoscale", nodeId, autoscale: after } as const),
      // A fixed fleet is the thing on the other side of this change, so both
      // directions name it — "fixed" rather than an absence the user has to
      // infer from a missing number.
      label:
        after === undefined
          ? `${nodeLabel(nodeId, afterDesign)} — autoscaling off, fixed fleet`
          : `${nodeLabel(nodeId, afterDesign)} — autoscales to ×${after.maxReplicas.toString()}${
              before === undefined ? "" : `, was ×${before.maxReplicas.toString()}`
            }`,
    })),
    ...diff.rateLimitChanged.map(({ nodeId, after }) => ({
      command:
        after === undefined
          ? ({ op: "unsetRateLimit", nodeId } as const)
          : ({ op: "setRateLimit", nodeId, rateLimitRps: after } as const),
      label:
        after === undefined
          ? `${nodeLabel(nodeId, afterDesign)} — no rate limit`
          : `${nodeLabel(nodeId, afterDesign)} — rate limit changed`,
    })),
    ...diff.observedChanged.map(({ nodeId, after }) => ({
      command: { op: "setObserved" as const, nodeId, observed: after ?? {} },
      label:
        after === undefined
          ? `${nodeLabel(nodeId, afterDesign)} — observed figures removed`
          : `${nodeLabel(nodeId, afterDesign)} — observed figures changed`,
    })),
  ];

  // A command that writes a value removes the entry of its field, so a removal
  // beside one is already done. An entry that `afterDesign` holds comes after the
  // value, or the value command would remove it.
  const fieldsWithNewValue = new Set([
    ...diff.paramsChanged.map(({ nodeId, key }) => `${nodeId}:${key}`),
    ...diff.replicasChanged.map(({ nodeId }) => `${nodeId}:replicas`),
    ...diff.componentsChanged.map(({ nodeId }) => `${nodeId}:componentId`),
    ...diff.rateLimitChanged.map(({ nodeId }) => `${nodeId}:rateLimitRps`),
  ]);
  const provenance: LabelledCommand[] = diff.provenanceChanged
    .filter(
      ({ nodeId, field, after }) =>
        after !== undefined || !fieldsWithNewValue.has(`${nodeId}:${field}`),
    )
    .map(({ nodeId, field, after }) => ({
      command:
        after === undefined
          ? ({ op: "unsetProvenance", nodeId, field } as const)
          : ({ op: "setProvenance", nodeId, field, source: after } as const),
      label:
        after === undefined
          ? `${nodeLabel(nodeId, afterDesign)} ${field} — source removed`
          : `${nodeLabel(nodeId, afterDesign)} ${field} — ${after}`,
    }));

  const connections: LabelledCommand[] = [
    ...diff.edgesAdded.flatMap((edgeId) => {
      const edge = getEdge(afterDesign, edgeId);
      return edge
        ? [
            {
              command: { op: "addEdge" as const, edge },
              label: `connected ${formatEdgeName(afterDesign, edgeId)}`,
            },
          ]
        : [];
    }),
    ...diff.edgesChanged.map(({ edgeId, patch }) => ({
      command: { op: "patchEdge" as const, edgeId, patch },
      label: `${formatEdgeName(afterDesign, edgeId)} — ${Object.keys(patch).join(", ")}`,
    })),
  ];

  /*
   * In `afterDesign`'s own array order, which is the one order that can satisfy a
   * group naming another as a child: nesting is schema-legal, and a group made
   * after its child sits after it here. A cycle no order can satisfy is
   * dropped and reported, which is the mechanism working rather than failing.
   */
  const grouped = new Set([...diff.groupsAdded, ...diff.groupsChanged]);
  const groups: LabelledCommand[] = (afterDesign.groups ?? [])
    .filter((group) => grouped.has(group.id))
    .map((group) => ({
      command: { op: "setGroup" as const, group },
      label: `${diff.groupsAdded.includes(group.id) ? "grouped" : "regrouped"} ${group.id}`,
    }));

  const title: LabelledCommand[] =
    diff.titleChanged === undefined
      ? []
      : [
          {
            command: { op: "setTitle" as const, title: diff.titleChanged.after },
            label: `renamed to “${diff.titleChanged.after}”`,
          },
        ];

  return [
    ...removals,
    ...additions,
    ...settings,
    ...provenance,
    ...connections,
    ...groups,
    ...title,
  ];
};

/** The fields of a node, outside `params`, that a source entry can describe. */
const NODE_FIELDS_WITH_SOURCE: ReadonlySet<string> = new Set([
  "replicas",
  "componentId",
  "rateLimitRps",
]);

/**
 * Every element one side touched, as keys two changesets can be compared on.
 *
 * A param is keyed by node AND key, because two people setting different params
 * on one node have not collided — that granularity is the difference between a
 * useful answer and "you both edited the database".
 */
const buildTouchedKeys = (diff: DesignDiff): Set<string> =>
  new Set([
    ...(diff.titleChanged === undefined ? [] : ["title"]),
    ...diff.nodesAdded.map((id) => `node:${id}`),
    ...diff.nodesRemoved.map((id) => `node:${id}`),
    ...diff.componentsChanged.map(({ nodeId }) => `componentId:${nodeId}`),
    ...diff.replicasChanged.map(({ nodeId }) => `replicas:${nodeId}`),
    ...diff.ownersChanged.map(({ nodeId }) => `owners:${nodeId}`),
    ...diff.autoscaleChanged.map(({ nodeId }) => `autoscale:${nodeId}`),
    ...diff.rateLimitChanged.map(({ nodeId }) => `rateLimitRps:${nodeId}`),
    ...diff.observedChanged.map(({ nodeId }) => `observed:${nodeId}`),
    ...diff.paramsChanged.map(({ nodeId, key }) => `param:${nodeId}:${key}`),
    // The key of the value that the entry describes: a source says what that
    // value rests on, so it collides with a change to the value.
    ...diff.provenanceChanged.map(({ nodeId, field }) =>
      NODE_FIELDS_WITH_SOURCE.has(field) ? `${field}:${nodeId}` : `param:${nodeId}:${field}`,
    ),
    ...diff.edgesAdded.map((id) => `edge:${id}`),
    ...diff.edgesRemoved.map((id) => `edge:${id}`),
    ...diff.edgesChanged.map(({ edgeId }) => `edge:${edgeId}`),
    ...diff.groupsAdded.map((id) => `group:${id}`),
    ...diff.groupsRemoved.map((id) => `group:${id}`),
    ...diff.groupsChanged.map((id) => `group:${id}`),
  ]);

/**
 * Whether one side removed a node the other side then built on.
 *
 * **The case the keys cannot see**, and the reason this takes designs rather
 * than two key sets: `removeNode` cascades, so my removal reaches an edge or a
 * group membership THEY added, and the two changesets name different elements
 * the whole time.
 */
const reachesRemoved = (
  removed: ReadonlySet<string>,
  diff: DesignDiff,
  design: Design,
): boolean => {
  if (removed.size === 0) return false;

  const hasEdgeReaching = [
    ...diff.edgesAdded,
    ...diff.edgesChanged.map(({ edgeId }) => edgeId),
  ].some((edgeId) => {
    const edge = getEdge(design, edgeId);
    return edge !== undefined && (removed.has(edge.from.nodeId) || removed.has(edge.to.nodeId));
  });

  const hasGroupReaching = [...diff.groupsAdded, ...diff.groupsChanged].some((groupId) =>
    (getGroup(design, groupId)?.childIds ?? []).some((child) => removed.has(child)),
  );

  return hasEdgeReaching || hasGroupReaching;
};

/**
 * Whether the two sides provably touched different things.
 *
 * **A computation, which is the whole point.** Phase 39 rejected ranking the
 * answers by which edits LOOK independent — "both touched the cache, they
 * touched opposite ends" — because a claim derived from a resemblance is not
 * defensible on a decision that can lose work. With a base, "different
 * elements" is a set intersection over ids, and the claim crosses the line the
 * phase drew. Phase 39
 *
 * Conservative in the direction that costs nothing: it answers `false` whenever
 * it is not sure, and every `false` means the tool says nothing at all.
 */
export const isDisjoint = (base: Design, mine: Design, theirs: Design): boolean => {
  const mineDiff = diffDesigns(base, mine);
  const theirsDiff = diffDesigns(base, theirs);

  const mineTouched = buildTouchedKeys(mineDiff);
  const hasSharedElement = [...buildTouchedKeys(theirsDiff)].some((key) => mineTouched.has(key));
  if (hasSharedElement) return false;

  return !(
    reachesRemoved(new Set(mineDiff.nodesRemoved), theirsDiff, theirs) ||
    reachesRemoved(new Set(theirsDiff.nodesRemoved), mineDiff, mine)
  );
};
