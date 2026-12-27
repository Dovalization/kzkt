import { ProvenanceSource } from "kzkt/primitives";
import { z } from "zod";

import {
  AutoscalePolicy,
  Design,
  Edge,
  EdgePatch,
  EdgeRoute,
  Group,
  LayoutHint,
  NodeInstance,
  ObservedFigures,
} from "./design";

/**
 * Every mutation is a serialisable command (invariant 8), which is what makes
 * undo, diff and run history one mechanism rather than three.
 *
 * Recursive through `batch`; see the note on `Matcher` for why the type is
 * hand-written rather than inferred. Optionals are spelled `| undefined` to
 * match what Zod infers under `exactOptionalPropertyTypes`.
 */
export type Command =
  /**
   * `index` puts the node back where it was; absent appends, which is what every
   * forward caller does. It exists because `removeNode`'s inverse has to restore
   * position as well as presence: `placedNodes` falls back to
   * `fallbackPosition(index)` for an unpositioned node, and every node in an
   * imported design is unpositioned. `addEdge` and `setGroup` carry it because
   * `edge-layer` and `graph-layer` draw in array order.
   */
  | {
      op: "addNode";
      node: NodeInstance;
      layout?: LayoutHint | undefined;
      index?: number | undefined;
    }
  | { op: "removeNode"; nodeId: string }
  /**
   * A different component for the same node. It removes no setting: the reducer
   * never reads the registry, so `toComponentChange` does that, and takes the names of lost ports away.
   */
  | { op: "setComponent"; nodeId: string; component: string }
  | { op: "setParam"; nodeId: string; key: string; value: number | string | boolean }
  /**
   * Removes a param key, so the registry default is in force again. Its own
   * variant rather than a nullable `setParam.value`, because overloading a value
   * slot with an operation is the shape of bug sparse params exist to avoid.
   */
  | { op: "unsetParam"; nodeId: string; key: string }
  | { op: "setReplicas"; nodeId: string; replicas: number }
  /**
   * What one field of a node rests on. `field` names a setting, or `component`
   * or `replicas`. An edge has no pair of its own: `patchEdge` takes a
   * `provenance`.
   */
  | { op: "setProvenance"; nodeId: string; field: string; source: ProvenanceSource }
  | { op: "unsetProvenance"; nodeId: string; field: string }
  /**
   * Whether this fleet grows with load, and how far.
   *
   * Its own pair rather than a nullable `autoscale`, for `unsetParam`'s reason:
   * absent means a fixed fleet, which is a real and different answer from any
   * policy, so a value slot doubling as an operation would make "no autoscaler"
   * unsayable except by writing one.
   */
  | { op: "setAutoscale"; nodeId: string; autoscale: AutoscalePolicy }
  | { op: "unsetAutoscale"; nodeId: string }
  | { op: "setRateLimit"; nodeId: string; rateLimitRps: NonNullable<NodeInstance["rateLimitRps"]> }
  | { op: "unsetRateLimit"; nodeId: string }
  /**
   * What production shows at a node. The command carries the whole set, and an
   * empty set removes the key: the three figures are one reading of one
   * dashboard, and a set that is one value has no separate operation to say
   * "none".
   */
  | { op: "setObserved"; nodeId: string; observed: ObservedFigures }
  /**
   * A node's own name, in force over the component's. Without one every
   * `client` on a board draws as "Client", which is the case that asked
   * for this: "Mobile" and "Web" are two nodes of one component, and a board
   * that cannot tell them apart is a board that cannot be read.
   *
   * Sparse the way `params` is — absent means the component's name — so
   * `unsetNodeLabel` is its own variant rather than a nullable `label`, for
   * `unsetParam`'s reason: a value slot doubling as an operation is the bug
   * sparseness exists to avoid.
   */
  | { op: "setNodeLabel"; nodeId: string; label: string }
  | { op: "unsetNodeLabel"; nodeId: string }
  | { op: "setNodeNotes"; nodeId: string; notes: string }
  | { op: "unsetNodeNotes"; nodeId: string }
  | { op: "setNodeOwners"; nodeId: string; owners: string[] }
  | { op: "unsetNodeOwners"; nodeId: string }
  | { op: "addEdge"; edge: Edge; index?: number | undefined }
  | { op: "removeEdge"; edgeId: string }
  | { op: "patchEdge"; edgeId: string; patch: EdgePatch }
  | { op: "setGroup"; group: Group; index?: number | undefined }
  | { op: "removeGroup"; groupId: string }
  | { op: "move"; nodeId: string; to: LayoutHint }
  /**
   * How an edge is drawn — its sides, its waypoints. The sidecar beside
   * `layout`, and the same pair of operations: `setEdgeRoute` writes and
   * `unsetEdgeRoute` returns the edge to the generated shape.
   */
  | { op: "setEdgeRoute"; edgeId: string; route: EdgeRoute }
  | { op: "unsetEdgeRoute"; edgeId: string }
  /**
   * Swap an edge's ends. **Its own inverse** where the ends name no port and rest
   * on nothing. Otherwise the inverse puts those back too.
   *
   * The port keys are dropped rather than swapped: they named a port chosen for
   * one direction, both are optional, and a reversed edge pointing at a port
   * that does not exist in the new direction is a rule's problem rather than a
   * reason to refuse the command. It is a SEMANTIC change, not a drawing one —
   * the flow really does go the other way afterwards — so unlike a route it
   * belongs in the canonical form.
   */
  | { op: "reverseEdge"; edgeId: string }
  /**
   * Drops a node's layout hint, returning it to the auto-layout row. `layout` is
   * sparse too, so the inverse of the FIRST drag on a node has to remove a key
   * rather than write one — and every node in an imported design is in exactly
   * that state. Nothing dispatches this forward.
   */
  | { op: "unsetLayout"; nodeId: string }
  /**
   * The document's own name. A command rather than a column write, so a rename
   * undoes, appears in the log with an author beside it, and reaches a room the
   * same way every other edit does.
   */
  | { op: "setTitle"; title: string }
  | { op: "setDescription"; description: string }
  /**
   * One entry of `ignore` on or off, so that a replay adds to the list of the other side.
   * `isRestore` puts back an entry that the design held, also one whose place it does not have.
   */
  | {
      op: "setIgnore";
      rule: string;
      at?: string | undefined;
      /** The two nodes that the call at `at` went between. It fails where the call goes between others. */
      between?: { from: string; to: string } | undefined;
      isIgnored: boolean;
      isRestore?: boolean | undefined;
    }
  | { op: "batch"; label: string; commands: Command[] };

/**
 * `z.ZodType<Command>` annotates the result, it does not check the members:
 * behind `z.lazy` TypeScript cannot see whether every arm of the union above
 * has a schema here. An arm added there and forgotten here compiles, dispatches
 * and undoes perfectly, and then fails only at the Server Action that re-parses
 * it -- as a swallowed autosave warning, which is the quietest possible place.
 *
 * `command-inverses.test.ts` is what actually enforces it: every op has a
 * round-trip sample there, each sample is parsed through this schema, and a
 * coverage guard fails if an op has no sample.
 */
export const Command: z.ZodType<Command> = z.lazy(() =>
  z.discriminatedUnion("op", [
    z.object({
      op: z.literal("addNode"),
      node: NodeInstance,
      layout: LayoutHint.optional(),
      index: z.number().optional(),
    }),
    z.object({ op: z.literal("removeNode"), nodeId: z.string() }),
    z.object({ op: z.literal("setComponent"), nodeId: z.string(), component: z.string() }),
    z.object({
      op: z.literal("setParam"),
      nodeId: z.string(),
      key: z.string(),
      value: z.union([z.number(), z.string(), z.boolean()]),
    }),
    z.object({ op: z.literal("unsetParam"), nodeId: z.string(), key: z.string() }),
    z.object({ op: z.literal("setReplicas"), nodeId: z.string(), replicas: z.number() }),
    z.object({
      op: z.literal("setProvenance"),
      nodeId: z.string(),
      field: z.string(),
      source: ProvenanceSource,
    }),
    z.object({ op: z.literal("unsetProvenance"), nodeId: z.string(), field: z.string() }),
    z.object({ op: z.literal("setAutoscale"), nodeId: z.string(), autoscale: AutoscalePolicy }),
    z.object({ op: z.literal("unsetAutoscale"), nodeId: z.string() }),
    z.object({
      op: z.literal("setRateLimit"),
      nodeId: z.string(),
      rateLimitRps: NodeInstance.shape.rateLimitRps.unwrap(),
    }),
    z.object({ op: z.literal("unsetRateLimit"), nodeId: z.string() }),
    z.object({ op: z.literal("setObserved"), nodeId: z.string(), observed: ObservedFigures }),
    z.object({ op: z.literal("setNodeLabel"), nodeId: z.string(), label: z.string() }),
    z.object({ op: z.literal("unsetNodeLabel"), nodeId: z.string() }),
    z.object({ op: z.literal("setNodeNotes"), nodeId: z.string(), notes: z.string() }),
    z.object({ op: z.literal("unsetNodeNotes"), nodeId: z.string() }),
    z.object({
      op: z.literal("setNodeOwners"),
      nodeId: z.string(),
      owners: z.array(z.string()),
    }),
    z.object({ op: z.literal("unsetNodeOwners"), nodeId: z.string() }),
    z.object({ op: z.literal("addEdge"), edge: Edge, index: z.number().optional() }),
    z.object({ op: z.literal("removeEdge"), edgeId: z.string() }),
    z.object({ op: z.literal("patchEdge"), edgeId: z.string(), patch: EdgePatch }),
    z.object({ op: z.literal("setGroup"), group: Group, index: z.number().optional() }),
    z.object({ op: z.literal("removeGroup"), groupId: z.string() }),
    z.object({ op: z.literal("move"), nodeId: z.string(), to: LayoutHint }),
    z.object({ op: z.literal("unsetLayout"), nodeId: z.string() }),
    z.object({ op: z.literal("setEdgeRoute"), edgeId: z.string(), route: EdgeRoute }),
    z.object({ op: z.literal("unsetEdgeRoute"), edgeId: z.string() }),
    z.object({ op: z.literal("reverseEdge"), edgeId: z.string() }),
    z.object({ op: z.literal("setTitle"), title: z.string() }),
    z.object({ op: z.literal("setDescription"), description: z.string() }),
    z.object({
      op: z.literal("setIgnore"),
      rule: z.string(),
      at: z.string().optional(),
      between: z.object({ from: z.string(), to: z.string() }).optional(),
      isIgnored: z.boolean(),
      isRestore: z.boolean().optional(),
    }),
    z.object({ op: z.literal("batch"), label: z.string(), commands: z.array(Command) }),
  ]),
);

/**
 * A command and what it did, in words — the pair `dispatch` takes and the part
 * of a `HistoryEntry` that is not bookkeeping.
 *
 * Named because a second producer of edits now exists: `toChangeset` derives
 * them from a merge base rather than from a session, and the replay machinery
 * should not have to invent a `logPosition` and a `createdAt` for something
 * that has neither yet.
 */
export interface LabelledCommand {
  command: Command;
  label: string;
}

export const HistoryEntry = z.object({
  /**
   * 1-based and never reused, so a position identifies one entry for the
   * document's life. `0` is the design before any command — the one position no
   * entry holds. Not called an index because it is not one.
   */
  logPosition: z.number(),
  /**
   * ISO 8601, from the dispatching client's clock. Never what orders the log —
   * `logPosition` is — and the persisted log stamps its own `createdAt` from
   * Postgres rather than trusting this one.
   */
  createdAt: z.string(),
  command: Command,
  /** Human label for the history timeline: "added cache", "scaled DB to 9". */
  label: z.string(),
  /**
   * Present when this entry exists to reverse an earlier one, naming it. An undo
   * is otherwise an ordinary entry carrying an ordinary command, and neither the
   * timeline nor the persisted log can recover the fact from the command alone.
   *
   * A redo names the UNDO it reverses rather than the original edit, so every
   * entry is named by at most one later entry.
   */
  undoesLogPosition: z.number().optional(),
  /** Full design every N commands, so replay stays cheap on long sessions. */
  snapshot: Design.optional(),
});
export type HistoryEntry = z.infer<typeof HistoryEntry>;
