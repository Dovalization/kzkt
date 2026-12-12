import { getNode } from "./lookup";

import type { Design } from "./design";
import type { ComponentDefinition, Param } from "kzkt/registry/component";

/**
 * The invariants `applyCommand` maintains, checked rather than assumed.
 *
 * A function rather than schema checks, unlike the registry's: every problem
 * here is well-shaped enough for Zod to parse happily, and resolving component
 * ids needs a registry that arrives as an argument — which a schema has nowhere
 * to put. SCHEMA has the contrast.
 *
 * Run where a design enters the system — load, import, paste — not after every
 * command. The reducer is what keeps these true; this is what proves it.
 */
export interface IntegrityProblem {
  /** The offending id, so a caller can highlight it rather than just report it. */
  subject: string;
  detail: string;
}

export class DesignIntegrityError extends Error {
  readonly problems: IntegrityProblem[];

  constructor(problems: IntegrityProblem[]) {
    super(problems.map((problem) => `${problem.subject}: ${problem.detail}`).join("\n"));
    this.name = "DesignIntegrityError";
    this.problems = problems;
  }
}

const findDuplicates = (ids: string[]): string[] => [
  ...new Set(ids.filter((id, index) => ids.indexOf(id) !== index)),
];

const findDuplicateIdProblems = (design: Design): IntegrityProblem[] =>
  [
    ...findDuplicates(design.nodes.map((node) => node.id)).map((id) => ["node", id] as const),
    ...findDuplicates(design.edges.map((edge) => edge.id)).map((id) => ["edge", id] as const),
    ...findDuplicates((design.groups ?? []).map((group) => group.id)).map(
      (id) => ["group", id] as const,
    ),
  ].map(([kind, id]) => ({
    subject: id,
    detail: `two ${kind}s share this id, so anything referring to it is ambiguous`,
  }));

const findNodeProblems = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): IntegrityProblem[] =>
  design.nodes.flatMap((node) =>
    components.has(node.componentId)
      ? []
      : [
          {
            subject: node.id,
            detail: `names component \`${node.componentId}\`, which is not in the registry`,
          },
        ],
  );

/**
 * Checked because drag-from-port is how nodes get added, so these strings are
 * written by the tool far more often than by a human.
 */
const findPortProblems = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): IntegrityProblem[] => {
  const getNodePorts = (nodeId: string, side: "in" | "out"): string[] | undefined => {
    const node = getNode(design, nodeId);
    const ports = node && components.get(node.componentId)?.ports[side];
    return ports?.map((port) => port.key);
  };

  return design.edges.flatMap((edge) =>
    (
      [
        ["out", edge.from.nodeId, edge.from.port],
        ["in", edge.to.nodeId, edge.to.port],
      ] as const
    ).flatMap(([side, nodeId, portKey]) => {
      if (portKey === undefined) return [];
      const keys = getNodePorts(nodeId, side);
      if (!keys || keys.includes(portKey)) return [];
      return [
        {
          subject: edge.id,
          detail: `uses ${side} port \`${portKey}\` on \`${nodeId}\`, which has no such port`,
        },
      ];
    }),
  );
};

/** What a `Param` of each kind will accept, so the message can name it. */
const PARAM_VALUE_TYPE: Record<Param["kind"], string> = {
  number: "number",
  enum: "string",
  boolean: "boolean",
  text: "string",
};

/**
 * A param a node sets that its component does not declare, or declares as
 * something else.
 *
 * **The same shape as `findPortProblems`, and it is here for the same reason:**
 * both are references into the registry that resolve to nothing, and both are
 * silent everywhere else. `params` is the only open key space in the format, so
 * no schema reaches it — `format/checks.ts` says so where it walks the same
 * record looking for secrets, and it is the one thing that walk is for.
 *
 * What made it worth writing is how completely nothing said otherwise. A design
 * setting `keySkew` on a `cache` — which declares `hitRate` and `notes`
 * and no sharding at all — parsed, passed integrity, passed `kzkt check`, and
 * solved to numbers identical in every digit to the same design without it.
 * `applyField` leaves such a param inert ON PURPOSE, because fabricating a
 * `sharding` block to hold it would hide a registry bug; the half that was
 * missing is the part where somebody is told.
 *
 * The kind is checked as well as the key, because `buildBaseline` guards
 * on `spec.kind !== "number" || typeof value !== "number"` and drops anything
 * that fails it — so `hitRate: "high"` is exactly as inert as a key that does
 * not exist, and exactly as quiet.
 *
 * A node whose component is not in the registry raises nothing here.
 * `findNodeProblems` already names that, and a second problem per param would bury
 * the one worth reading.
 */
const findParamProblems = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): IntegrityProblem[] =>
  design.nodes.flatMap((node) => {
    const component = components.get(node.componentId);
    if (!component) return [];

    const declared = new Map(component.params.map((spec) => [spec.key, spec]));

    return Object.entries(node.params ?? {}).flatMap(([key, value]) => {
      const spec = declared.get(key);
      if (spec === undefined) {
        return [
          {
            subject: node.id,
            detail: `sets \`${key}\`, which \`${node.componentId}\` does not declare — so nothing reads it`,
          },
        ];
      }

      const wanted = PARAM_VALUE_TYPE[spec.kind];
      if (typeof value === wanted) return [];

      return [
        {
          subject: node.id,
          detail: `sets \`${key}\` to a ${typeof value}, but it is declared as a ${spec.kind} — so nothing reads it`,
        },
      ];
    });
  });

const findEdgeProblems = (design: Design): IntegrityProblem[] => {
  const nodeIds = new Set(design.nodes.map((node) => node.id));

  return design.edges.flatMap((edge) =>
    [edge.from.nodeId, edge.to.nodeId]
      .filter((nodeId) => !nodeIds.has(nodeId))
      .map((nodeId) => ({
        subject: edge.id,
        detail: `points at node \`${nodeId}\`, which is not in this design`,
      })),
  );
};

const findGroupProblems = (design: Design): IntegrityProblem[] => {
  const groups = design.groups ?? [];
  const known = new Set([
    ...design.nodes.map((node) => node.id),
    ...groups.map((group) => group.id),
  ]);

  return groups.flatMap((group) => [
    ...group.childIds
      .filter((child) => !known.has(child))
      .map((child) => ({
        subject: group.id,
        detail: `claims a child \`${child}\` that is not in this design`,
      })),
    ...(group.parentId && !known.has(group.parentId)
      ? [
          {
            subject: group.id,
            detail: `names a parent \`${group.parentId}\` that is not in this design`,
          },
        ]
      : []),
  ]);
};

/**
 * Every problem at once rather than the first: a design that fails one of these
 * usually fails several, and reporting them one reload at a time turns a single
 * fix into a queue.
 */
export function findIntegrityProblems(
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): IntegrityProblem[] {
  return [
    ...findDuplicateIdProblems(design),
    ...findNodeProblems(design, components),
    ...findEdgeProblems(design),
    ...findPortProblems(design, components),
    ...findParamProblems(design, components),
    ...findGroupProblems(design),
  ];
}

/** The same check where the caller has nothing useful to do but refuse. */
export function assertDesignIntegrity(
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): void {
  const problems = findIntegrityProblems(design, components);
  if (problems.length === 0) return;
  throw new DesignIntegrityError(problems);
}
