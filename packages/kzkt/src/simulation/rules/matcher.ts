import { matchesEdge, matchesNode } from "./predicates";

import type { RuleContext } from "./context";
import type { Matcher } from "kzkt/registry/rule";

/**
 * A matcher evaluates to a SET of subjects, not to a boolean over one.
 *
 * That is what lets the natural rule read naturally — an archetype clause and a
 * replica clause under one `all` — and it is what gives a finding something to
 * name. `all` intersects, `any` unions, `none` complements.
 *
 * Every operation is written as a filter over the design in document order
 * rather than as a set operation over the operands' results. Same answers, but the
 * ordering is then a property of the document instead of an accident of which
 * operand ran first — and `Finding.subjects` inherits it. Findings ride the same
 * determinism contract `solve()` does: a rule whose subjects reordered between
 * identical inputs would break run history exactly the way an unseeded RNG
 * would. The cost is O(V) per operation on a graph with tens of nodes.
 */

export interface MatchSet {
  nodes: ReadonlySet<string>;
  edges: ReadonlySet<string>;
}

const EMPTY: MatchSet = { nodes: new Set(), edges: new Set() };

/**
 * Which sides of the graph a matcher is about, structurally — before it is run
 * against anything.
 *
 * Only `none` needs this, and it needs it badly. Complementing both kinds
 * unconditionally would make `none: { of: <a node matcher> }` match every edge
 * in the design, because a node matcher's edge set is empty and the complement
 * of empty is everything. "No datastore with one replica" would then quietly
 * also mean "every edge", which is not a mistake anyone would find by reading
 * the rule.
 */
interface Domain {
  hasNodes: boolean;
  hasEdges: boolean;
}

const NEITHER: Domain = { hasNodes: false, hasEdges: false };

const domainFrom = (matcher: Matcher): Domain => {
  switch (matcher.kind) {
    case "node":
      return { hasNodes: true, hasEdges: false };
    case "edge":
      return { hasNodes: false, hasEdges: true };
    case "none":
      return domainFrom(matcher.of);
    case "all":
    case "any":
      return matcher.of.reduce<Domain>((domain, operand) => {
        const operandDomain = domainFrom(operand);
        return {
          hasNodes: domain.hasNodes || operandDomain.hasNodes,
          hasEdges: domain.hasEdges || operandDomain.hasEdges,
        };
      }, NEITHER);
  }
};

export const matchSubjects = (matcher: Matcher, context: RuleContext): MatchSet => {
  const nodesWhere = (keep: (id: string) => boolean): ReadonlySet<string> =>
    new Set(context.design.nodes.filter((node) => keep(node.id)).map((node) => node.id));

  const edgesWhere = (keep: (id: string) => boolean): ReadonlySet<string> =>
    new Set(context.design.edges.filter((edge) => keep(edge.id)).map((edge) => edge.id));

  switch (matcher.kind) {
    case "node":
      return {
        nodes: new Set(
          context.design.nodes
            .filter((node) => matchesNode(node, matcher.where, context))
            .map((node) => node.id),
        ),
        edges: EMPTY.edges,
      };

    case "edge":
      return {
        nodes: EMPTY.nodes,
        edges: new Set(
          context.design.edges
            .filter((edge) => matchesEdge(edge, matcher.where, context))
            .map((edge) => edge.id),
        ),
      };

    // Intersection and union differ only in the quantifier. Note what `all`
    // makes of a node matcher and an edge matcher together: empty on both
    // kinds, so the rule parses, validates, and never fires. Neither the type
    // system nor a schema check can see that — the corpus test is the guard.
    case "all":
    case "any": {
      const operands = matcher.of.map((operand) => matchSubjects(operand, context));
      const holds =
        matcher.kind === "all"
          ? (has: (operand: MatchSet) => boolean) => operands.every(has)
          : (has: (operand: MatchSet) => boolean) => operands.some(has);

      return {
        nodes: nodesWhere((id) => holds((operand) => operand.nodes.has(id))),
        edges: edgesWhere((id) => holds((operand) => operand.edges.has(id))),
      };
    }

    case "none": {
      const inner = matchSubjects(matcher.of, context);
      const domain = domainFrom(matcher.of);

      return {
        nodes: domain.hasNodes ? nodesWhere((id) => !inner.nodes.has(id)) : EMPTY.nodes,
        edges: domain.hasEdges ? edgesWhere((id) => !inner.edges.has(id)) : EMPTY.edges,
      };
    }
  }
};

/** Whether a match set names anything at all — a rule fires or it does not. */
export const isEmpty = (subjects: MatchSet): boolean =>
  subjects.nodes.size === 0 && subjects.edges.size === 0;
