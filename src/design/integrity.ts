import type { Design } from "@/design/design";
import type { ComponentDef } from "@/registry/component";

/**
 * The invariants `applyCommand` maintains, written down once so they can be
 * checked instead of assumed.
 *
 * These are not schema work, for two reasons. Every problem below is
 * well-shaped — a node naming a component that does not exist is a perfectly
 * good string, an edge pointing at a deleted node is a perfectly good reference
 * — so Zod parses all of them happily. And resolving component ids needs the
 * registry, which `engine/` may not load; it arrives as an argument, and a
 * schema has nowhere to put one.
 *
 * The failure this exists to prevent is the one the seed design shipped with:
 * it named `client` where the registry id is `traffic.client`, and because
 * nothing resolved component ids yet, every test passed. It would have
 * surfaced in the solver as a node with no capacity — a `NaN` three layers from
 * its cause.
 *
 * Run it where a design enters the system: load, import, paste. Not after every
 * command — the reducer is what keeps these true, and this is what proves it.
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
    ...duplicates((design.containers ?? []).map((container) => container.id)).map(
      (id) => ["container", id] as const,
    ),
  ].map(([kind, id]) => ({
    subject: id,
    detail: `two ${kind}s share this id, so anything referring to it is ambiguous`,
  }));

const nodeProblems = (
  design: Design,
  components: ReadonlyMap<string, ComponentDef>,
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
 * A port key that resolves to nothing is checked here because drag-from-port is
 * how nodes get added, so these strings are written by the tool far more often
 * than by a human — and a typo in generated wiring is the kind that survives
 * review.
 */
const portProblems = (
  design: Design,
  components: ReadonlyMap<string, ComponentDef>,
): IntegrityProblem[] => {
  const portsOf = (nodeId: string, side: "in" | "out"): string[] | undefined => {
    const node = design.nodes.find((candidate) => candidate.id === nodeId);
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
      const keys = portsOf(nodeId, side);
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

const containerProblems = (design: Design): IntegrityProblem[] => {
  const containers = design.containers ?? [];
  const known = new Set([
    ...design.nodes.map((node) => node.id),
    ...containers.map((container) => container.id),
  ]);

  return containers.flatMap((container) => [
    ...container.children
      .filter((child) => !known.has(child))
      .map((child) => ({
        subject: container.id,
        detail: `claims a child \`${child}\` that is not in this design`,
      })),
    ...(container.parent && !known.has(container.parent)
      ? [
          {
            subject: container.id,
            detail: `names a parent \`${container.parent}\` that is not in this design`,
          },
        ]
      : []),
  ]);
};

/**
 * Every problem at once, rather than the first.
 *
 * A design that fails one of these usually fails several — a mistyped component
 * id is rarely alone — and reporting them one reload at a time turns a single
 * fix into a queue.
 */
export function findIntegrityProblems(
  design: Design,
  components: ReadonlyMap<string, ComponentDef>,
): IntegrityProblem[] {
  return [
    ...duplicateProblems(design),
    ...nodeProblems(design, components),
    ...edgeProblems(design),
    ...portProblems(design, components),
    ...containerProblems(design),
  ];
}

/** The same check where the caller has nothing useful to do but refuse. */
export function assertDesignIntegrity(
  design: Design,
  components: ReadonlyMap<string, ComponentDef>,
): void {
  const problems = findIntegrityProblems(design, components);
  if (problems.length === 0) return;
  throw new DesignIntegrityError(problems);
}
