import { z } from "zod";

import { Design, Edge, EdgePatch, Group, LayoutHint, NodeInstance } from "./design";

/**
 * Every mutation is a serialisable command. This is the decision that makes
 * three separately-scoped features fall out of one implementation:
 *
 *   undo/redo   walk the log
 *   diff        compare the design at any two points in the log
 *   run history re-solve an earlier snapshot (solve is pure, so this is exact)
 *
 * Built the usual way — an ad-hoc stack of inverse operations — you get undo,
 * and then rebuild the machinery twice.
 *
 * Recursive through `batch`; see the note on `Matcher` for why the type is
 * hand-written. Optionals are spelled `| undefined` to match what Zod infers
 * under `exactOptionalPropertyTypes`.
 */
export type Command =
  /**
   * `index` puts the node back where it was; absent appends, which is what
   * every forward caller does. It exists because `removeNode`'s inverse has to
   * restore position, not just presence: `placedNodes` falls back to
   * `fallbackPosition(index)` for a node with no layout hint, so appending a
   * restored node visibly reshuffles the auto-layout row — and every node in an
   * imported design is unpositioned, since neither importer writes layout.
   * `addEdge` and `setGroup` carry it for the same reason, one step subtler:
   * `edge-layer` and `graph-layer` both draw in array order.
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
   * Removes a param key, so the registry default is in force again.
   *
   * The twelfth variant rather than a nullable `setParam.value`: `null` has only
   * ever meant genuine absence in this codebase, never an instruction, and
   * overloading a value slot with an operation is the shape of bug sparse params
   * exist to avoid. `docs/MILESTONE-15.md` step 0 has the full reasoning,
   * including why normalising inside `applyCommand` was rejected — it needs the
   * registry, and it makes replay depend on the registry version.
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
   * Drops a node's layout hint, returning it to the auto-layout row.
   *
   * `unsetParam`'s twin, for the same reason and on the same shape: `layout` is
   * a sparse map too, so the inverse of the FIRST drag on a node has to remove
   * a key rather than write one. Reachable and not rare — neither importer
   * writes layout, and a chain starter states none, so every node in an
   * imported design is in exactly that state.
   *
   * Nothing dispatches this forward; it exists so `move` has an inverse.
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
   * Where this entry sits in the log, 1-based, and never reused — the log is
   * append-only, so a position identifies one entry for the document's life.
   * `0` is the design before any command, which is the one position no entry
   * holds. Not called an index because it is not one.
   */
  logPosition: z.number(),
  /**
   * When this entry was created, ISO 8601. Written from the dispatching
   * client's wall clock today and read by nothing — `logPosition` is what
   * orders the log, and the timeline indexes by position. Phase 16 makes it
   * visible and Phase 17 moves the stamp server-side, where a user's clock
   * stops being trusted; neither changes what the field means.
   */
  createdAt: z.string(),
  command: Command,
  /** Human label for the history timeline: "added cache", "scaled DB to 9". */
  label: z.string(),
  /**
   * Present when this entry exists to reverse an earlier one, naming it.
   *
   * An undo is an ordinary entry carrying an ordinary command — the inverse —
   * so nothing downstream has to know it was an undo. This says so anyway,
   * because two readers need it and neither can recover it from the command:
   * the timeline, so an entry reads "undid scaled api to 4" rather than as a
   * bare inverse, and Phase 16's persisted log, where the same question gets
   * asked of a document nobody has open.
   *
   * A redo names the undo it reverses, not the original edit, so the chain
   * stays one-to-one: every entry is named by at most one later entry.
   */
  undoesLogPosition: z.number().optional(),
  /** Full design every N commands, so replay stays cheap on long sessions. */
  snapshot: Design.optional(),
});
export type HistoryEntry = z.infer<typeof HistoryEntry>;
