import { applyCommand } from "./commands";
import { diffDesigns } from "./diff";
import {
  buildEdgeDisplayName,
  formatEdgeDisplayName,
  type RequestClassTitle,
} from "./display-name";
import { isOtherCall, listPlaceIds, toIgnoreKey } from "./ignore";
import { getEdge, getGroup, getNode } from "./lookup";

import type { Design, EdgePatch, IgnoreEntry } from "./design";
import type { DesignDiff } from "./diff";
import type { Command, LabelledCommand } from "./history";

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
 * - **An edge that moved off a removed node before that node goes.** The base still
 *   has the edge there, so the removal would take it. Its new end can be a node that
 *   was added, so the added nodes come first of all.
 * - **`index` is never carried.** Array position is not semantic
 *   (`toCanonicalDesignForm` sorts), and a position from `afterDesign` means nothing in
 *   the document this replays onto.
 */
export const toChangeset = (
  base: Design,
  afterDesign: Design,
  nodeLabel: NodeLabelLookup = getLabelOrId,
  requestClasses: readonly RequestClassTitle[] = [],
  /** The design that the edits are made on, where it is not `base`. */
  onto: Design = base,
): LabelledCommand[] => {
  const diff = diffDesigns(base, afterDesign);

  const formatEdgeName = (design: Design, edgeId: string): string => {
    const edge = getEdge(design, edgeId);
    if (!edge) return edgeId;
    const displayName = buildEdgeDisplayName(
      edge,
      design.edges,
      (nodeId) => nodeLabel(nodeId, design),
      requestClasses,
    );
    return formatEdgeDisplayName(displayName);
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

  /**
   * A command that writes a value removes the source of the old one. The diff does not list a source
   * that is the same on both sides, so it goes with the value.
   */
  const withKeptSource = (nodeId: string, field: string, command: Command): Command => {
    const source = getNode(afterDesign, nodeId)?.provenance?.[field]?.source;
    const isSourceChanged = diff.provenanceChanged.some(
      (change) => change.nodeId === nodeId && change.field === field,
    );
    if (source === undefined || isSourceChanged) return command;
    const label = `${field} — ${source}`;
    return {
      op: "batch",
      label,
      commands: [command, { op: "setProvenance", nodeId, field, source }],
    };
  };

  const settings: LabelledCommand[] = [
    ...diff.componentsChanged.map(({ nodeId, before, after }) => ({
      command: withKeptSource(nodeId, "componentId", {
        op: "setComponent",
        nodeId,
        component: after,
      }),
      label: `${nodeLabel(nodeId, afterDesign)} — ${before} → ${after}`,
    })),
    ...diff.replicasChanged.map(({ nodeId, before, after }) => ({
      command: withKeptSource(nodeId, "replicas", { op: "setReplicas", nodeId, replicas: after }),
      label: `${nodeLabel(nodeId, afterDesign)} ×${before.toString()} → ×${after.toString()}`,
    })),
    ...diff.paramsChanged.map(({ nodeId, key, before, after }) => ({
      command:
        after === undefined
          ? ({ op: "unsetParam", nodeId, key } as const)
          : // The diff's own value, which came out of a sparse `params` record
            // and so is already one of the three a param can hold.
            withKeptSource(nodeId, key, {
              op: "setParam",
              nodeId,
              key,
              value: after as number | string | boolean,
            }),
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
    ...diff.notesChanged.map(({ nodeId, after }) => ({
      command:
        after === undefined
          ? ({ op: "unsetNodeNotes", nodeId } as const)
          : ({ op: "setNodeNotes", nodeId, notes: after } as const),
      label: `${nodeLabel(nodeId, afterDesign)} — notes ${after === undefined ? "cleared" : "changed"}`,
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
          : withKeptSource(nodeId, "rateLimitRps", {
              op: "setRateLimit",
              nodeId,
              rateLimitRps: after,
            }),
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

  /**
   * The same as `withKeptSource`, for an edge. It holds its sources in one field, so a patch of that
   * field writes all of them. Only the sources of what this side changed are from here, or a figure of
   * the other side would read as measured, and nobody measured it.
   */
  const withOwnEdgeSources = (edgeId: string, patch: EdgePatch): EdgePatch => {
    const { provenance: _all, ...ownPatch } = patch;
    const before = getEdge(base, edgeId)?.provenance ?? {};
    const after = getEdge(afterDesign, edgeId)?.provenance ?? {};
    const isOwn = (field: string): boolean =>
      field in ownPatch || before[field]?.source !== after[field]?.source;

    const ownSources = Object.entries(after).filter(([field]) => isOwn(field));
    const isOnlyValues = ownSources.length === 0 && !("provenance" in patch);
    if (isOnlyValues) return patch;

    const theirs = getEdge(onto, edgeId)?.provenance ?? {};
    const theirSources = Object.entries(theirs).filter(([field]) => !isOwn(field));
    const sources = Object.fromEntries([...theirSources, ...ownSources]);
    return { ...ownPatch, provenance: Object.keys(sources).length === 0 ? undefined : sources };
  };

  const toEdgePatchCommand = ({
    edgeId,
    patch,
  }: DesignDiff["edgesChanged"][number]): LabelledCommand => ({
    command: { op: "patchEdge", edgeId, patch: withOwnEdgeSources(edgeId, patch) },
    label: `${formatEdgeName(afterDesign, edgeId)} — ${Object.keys(patch).join(", ")}`,
  });
  const isMovedOffRemovedNode = (edgeId: string): boolean => {
    const edge = getEdge(base, edgeId);
    const ends = edge ? [edge.from.nodeId, edge.to.nodeId] : [];
    return ends.some((nodeId) => diff.nodesRemoved.includes(nodeId));
  };
  const moves: LabelledCommand[] = diff.edgesChanged
    .filter(({ edgeId }) => isMovedOffRemovedNode(edgeId))
    .map(toEdgePatchCommand);

  const connections: LabelledCommand[] = [
    ...diff.edgesAdded.flatMap((edgeId) => {
      const edge = getEdge(afterDesign, edgeId);
      if (edge === undefined) return [];

      // A new edge takes its path along, as a new node takes its place.
      const route = afterDesign.routes?.[edgeId];
      const label = `connected ${formatEdgeName(afterDesign, edgeId)}`;
      const add: Command = { op: "addEdge", edge };
      const command: Command =
        route === undefined
          ? add
          : { op: "batch", label, commands: [add, { op: "setEdgeRoute", edgeId, route }] };
      return [{ command, label }];
    }),
    ...diff.edgesChanged
      .filter(({ edgeId }) => !isMovedOffRemovedNode(edgeId))
      .map(toEdgePatchCommand),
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

  const description: LabelledCommand[] =
    diff.descriptionChanged === undefined
      ? []
      : [
          {
            command: {
              op: "setDescription" as const,
              description: diff.descriptionChanged.after,
            },
            label: "changed the description",
          },
        ];

  const edits = [
    ...additions,
    ...moves,
    ...removals,
    ...settings,
    ...provenance,
    ...connections,
    ...groups,
    ...title,
    ...description,
  ];
  const getPlaceName = (design: Design, at: string): string =>
    getNode(design, at) === undefined ? formatEdgeName(design, at) : nodeLabel(at, design);
  return [...edits, ...buildIgnoreEdits(diff, onto, afterDesign, edits, getPlaceName)];
};

/** What the edits leave of a design, where one that cannot be made is left out as a replay does. */
const applyWhatFits = (design: Design, edits: readonly LabelledCommand[]): Design =>
  edits.reduce((current, { command }) => {
    try {
      return applyCommand(current, command).design;
    } catch {
      return current;
    }
  }, design);

/** The two nodes of the call that an entry is at, or nothing where it is at a node. */
const getEnds = (design: Design, at: string | undefined) => {
  const edge = at === undefined ? undefined : getEdge(design, at);
  return edge === undefined ? undefined : { from: edge.from.nodeId, to: edge.to.nodeId };
};

/**
 * One edit for each entry, after the other edits, against the list that those leave. An entry for a
 * call carries the two nodes that it was made for, so a replay onto another connection does not take
 * it, and names it. An entry that both sides hold comes back where a replayed move took it out. An
 * entry of the other side that the edits take out is given an edit too, which fails and names it.
 */
const buildIgnoreEdits = (
  diff: DesignDiff,
  onto: Design,
  after: Design,
  edits: readonly LabelledCommand[],
  getPlaceName: (design: Design, at: string) => string,
): LabelledCommand[] => {
  const left = new Set((applyWhatFits(onto, edits).ignore ?? []).map(toIgnoreKey));
  const held = new Set((onto.ignore ?? []).map(toIgnoreKey));
  const added = new Set(diff.ignoresAdded.map(toIgnoreKey));
  const taken = (after.ignore ?? []).filter((entry) => {
    const key = toIgnoreKey(entry);
    return added.has(key) || (held.has(key) && !left.has(key));
  });

  const removed = new Set(diff.ignoresRemoved.map(toIgnoreKey));
  const again = new Set(taken.map(toIgnoreKey));
  const lost = (onto.ignore ?? []).filter((entry) => {
    const key = toIgnoreKey(entry);
    return !left.has(key) && !removed.has(key) && !again.has(key);
  });

  const describe = (verb: string, { rule, at }: IgnoreEntry, design: Design) =>
    at === undefined ? `${verb} ${rule}` : `${verb} ${rule} at ${getPlaceName(design, at)}`;
  const toIgnoring = (entry: IgnoreEntry, design: Design): LabelledCommand => {
    const between = getEnds(design, entry.at);
    return {
      command: { op: "setIgnore", ...entry, between, isIgnored: true },
      label: describe("ignored", entry, design),
    };
  };

  return [
    ...diff.ignoresRemoved.map((entry) => ({
      command: { op: "setIgnore" as const, ...entry, isIgnored: false },
      label: describe("stopped ignoring", entry, after),
    })),
    ...taken.map((entry) => toIgnoring(entry, after)),
    ...lost.map((entry) => toIgnoring(entry, onto)),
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
    ...(diff.descriptionChanged === undefined ? [] : ["description"]),
    ...[...diff.ignoresAdded, ...diff.ignoresRemoved].map(
      (entry) => `ignore:${toIgnoreKey(entry)}`,
    ),
    ...diff.nodesAdded.map((id) => `node:${id}`),
    ...diff.nodesRemoved.map((id) => `node:${id}`),
    ...diff.componentsChanged.map(({ nodeId }) => `componentId:${nodeId}`),
    ...diff.replicasChanged.map(({ nodeId }) => `replicas:${nodeId}`),
    ...diff.ownersChanged.map(({ nodeId }) => `owners:${nodeId}`),
    ...diff.notesChanged.map(({ nodeId }) => `notes:${nodeId}`),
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

  const hasIgnoreReaching = diff.ignoresAdded.some(({ at }) => at !== undefined && removed.has(at));

  return hasEdgeReaching || hasGroupReaching || hasIgnoreReaching;
};

/** Whether one side switched a rule off at a place of the base that the other removed or moved. */
const ignoresAGonePlace = (diff: DesignDiff, base: Design, other: Design): boolean => {
  const before = listPlaceIds(base);
  const after = listPlaceIds(other);
  return diff.ignoresAdded.some(({ at }) => {
    if (at === undefined || !before.has(at)) return false;
    const between = getEnds(base, at);
    return !after.has(at) || (between !== undefined && isOtherCall(other, at, between));
  });
};

export const isDisjoint = (base: Design, mine: Design, theirs: Design): boolean => {
  const mineDiff = diffDesigns(base, mine);
  const theirsDiff = diffDesigns(base, theirs);

  const mineTouched = buildTouchedKeys(mineDiff);
  const hasSharedElement = [...buildTouchedKeys(theirsDiff)].some((key) => mineTouched.has(key));
  if (hasSharedElement) return false;

  return !(
    ignoresAGonePlace(mineDiff, base, theirs) ||
    ignoresAGonePlace(theirsDiff, base, mine) ||
    reachesRemoved(new Set(mineDiff.nodesRemoved), theirsDiff, theirs) ||
    reachesRemoved(new Set(theirsDiff.nodesRemoved), mineDiff, mine)
  );
};
