import { nodeById } from "./lookup";

import type { Design } from "./design";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * The invariants `applyCommand` maintains, checked rather than assumed.
 *
 * A function rather than schema checks, unlike the registry's: every problem
 * here is well-shaped enough for Zod to parse happily, and resolving component
 * ids needs a registry that arrives as an argument — which a schema has nowhere
 * to put. `docs/SCHEMA.md` has the contrast.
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

const duplicates = (ids: string[]): string[] => [
  ...new Set(ids.filter((id, index) => ids.indexOf(id) !== index)),
];

const duplicateProblems = (design: Design): IntegrityProblem[] =>
  [
    ...duplicates(design.nodes.map((node) => node.id)).map((id) => ["node", id] as const),
    ...duplicates(design.edges.map((edge) => edge.id)).map((id) => ["edge", id] as const),
    ...duplicates((design.groups ?? []).map((group) => group.id)).map(
      (id) => ["group", id] as const,
    ),
  ].map(([kind, id]) => ({
    subject: id,
    detail: `two ${kind}s share this id, so anything referring to it is ambiguous`,
  }));

const nodeProblems = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): IntegrityProblem[] =>
  design.nodes.flatMap((node) =>
    components.has(node.component)
      ? []
      : [
          {
            subject: node.id,
            detail: `names component \`${node.component}\`, which is not in the registry`,
          },
        ],
  );

/**
 * Checked because drag-from-port is how nodes get added, so these strings are
 * written by the tool far more often than by a human.
 */
const portProblems = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
): IntegrityProblem[] => {
  const nodePorts = (nodeId: string, side: "in" | "out"): string[] | undefined => {
    const node = nodeById(design, nodeId);
    const ports = node && components.get(node.component)?.ports[side];
    return ports?.map((port) => port.key);
  };

  return design.edges.flatMap((edge) =>
    (
      [
        ["out", edge.from.node, edge.from.port],
        ["in", edge.to.node, edge.to.port],
      ] as const
    ).flatMap(([side, nodeId, portKey]) => {
      if (portKey === undefined) return [];
      const keys = nodePorts(nodeId, side);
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

const edgeProblems = (design: Design): IntegrityProblem[] => {
  const nodeIds = new Set(design.nodes.map((node) => node.id));

  return design.edges.flatMap((edge) =>
    [edge.from.node, edge.to.node]
      .filter((nodeId) => !nodeIds.has(nodeId))
      .map((nodeId) => ({
        subject: edge.id,
        detail: `points at node \`${nodeId}\`, which is not in this design`,
      })),
  );
};

const groupProblems = (design: Design): IntegrityProblem[] => {
  const groups = design.groups ?? [];
  const known = new Set([
    ...design.nodes.map((node) => node.id),
    ...groups.map((group) => group.id),
  ]);

  return groups.flatMap((group) => [
    ...group.children
      .filter((child) => !known.has(child))
      .map((child) => ({
        subject: group.id,
        detail: `claims a child \`${child}\` that is not in this design`,
      })),
    ...(group.parent && !known.has(group.parent)
      ? [
          {
            subject: group.id,
            detail: `names a parent \`${group.parent}\` that is not in this design`,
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
    ...duplicateProblems(design),
    ...nodeProblems(design, components),
    ...edgeProblems(design),
    ...portProblems(design, components),
    ...groupProblems(design),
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
