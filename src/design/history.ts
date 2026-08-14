import { z } from "zod";

import { Design, Edge, EdgePatch, Group, LayoutHint, NodeInstance } from "./design";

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
  | { op: "setParam"; nodeId: string; key: string; value: number | string | boolean }
  /**
   * Removes a param key, so the registry default is in force again. Its own
   * variant rather than a nullable `setParam.value`, because overloading a value
   * slot with an operation is the shape of bug sparse params exist to avoid.
   */
  | { op: "unsetParam"; nodeId: string; key: string }
  | { op: "setReplicas"; nodeId: string; replicas: number }
  | { op: "addEdge"; edge: Edge; index?: number | undefined }
  | { op: "removeEdge"; edgeId: string }
  | { op: "patchEdge"; edgeId: string; patch: EdgePatch }
  | { op: "setGroup"; group: Group; index?: number | undefined }
  | { op: "removeGroup"; groupId: string }
  | { op: "move"; nodeId: string; to: LayoutHint }
  /**
   * Drops a node's layout hint, returning it to the auto-layout row. `layout` is
   * sparse too, so the inverse of the FIRST drag on a node has to remove a key
   * rather than write one — and every node in an imported design is in exactly
   * that state. Nothing dispatches this forward.
   */
  | { op: "unsetLayout"; nodeId: string }
  | { op: "batch"; label: string; commands: Command[] };

export const Command: z.ZodType<Command> = z.lazy(() =>
  z.discriminatedUnion("op", [
    z.object({
      op: z.literal("addNode"),
      node: NodeInstance,
      layout: LayoutHint.optional(),
      index: z.number().optional(),
    }),
    z.object({ op: z.literal("removeNode"), nodeId: z.string() }),
    z.object({
      op: z.literal("setParam"),
      nodeId: z.string(),
      key: z.string(),
      value: z.union([z.number(), z.string(), z.boolean()]),
    }),
    z.object({ op: z.literal("unsetParam"), nodeId: z.string(), key: z.string() }),
    z.object({ op: z.literal("setReplicas"), nodeId: z.string(), replicas: z.number() }),
    z.object({ op: z.literal("addEdge"), edge: Edge, index: z.number().optional() }),
    z.object({ op: z.literal("removeEdge"), edgeId: z.string() }),
    z.object({ op: z.literal("patchEdge"), edgeId: z.string(), patch: EdgePatch }),
    z.object({ op: z.literal("setGroup"), group: Group, index: z.number().optional() }),
    z.object({ op: z.literal("removeGroup"), groupId: z.string() }),
    z.object({ op: z.literal("move"), nodeId: z.string(), to: LayoutHint }),
    z.object({ op: z.literal("unsetLayout"), nodeId: z.string() }),
    z.object({ op: z.literal("batch"), label: z.string(), commands: z.array(Command) }),
  ]),
);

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
