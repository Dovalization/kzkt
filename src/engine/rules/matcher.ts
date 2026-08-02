import { matchesEdge, matchesNode } from "./predicates";

import type { Matcher } from "../schema";
import type { RuleContext } from "./context";

/**
 * A matcher evaluates to a SET of subjects, not to a boolean over one.
 *
 * That is what lets the natural rule read naturally — an archetype clause and a
 * replica clause under one `all` — and it is what gives a finding something to
 * name. `all` intersects, `any` unions, `none` complements.
 *
 * Every operation is written as a filter over the scene in document order
 * rather than as a set operation over the arms' results. Same answers, but the
 * ordering is then a property of the document instead of an accident of which
 * arm ran first — and `Finding.subjects` inherits it. Findings ride the same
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
 * in the scene, because a node matcher's edge set is empty and the complement
 * of empty is everything. "No datastore with one replica" would then quietly
 * also mean "every edge", which is not a mistake anyone would find by reading
 * the rule.
 */
interface Domain {
  nodes: boolean;
  edges: boolean;
}

const NEITHER: Domain = { nodes: false, edges: false };

const domainOf = (matcher: Matcher): Domain => {
  switch (matcher.kind) {
    case "node":
      return { nodes: true, edges: false };
    case "edge":
      return { nodes: false, edges: true };
    case "none":
      return domainOf(matcher.of);
    case "all":
    case "any":
      return matcher.of.reduce<Domain>((domain, arm) => {
        const armDomain = domainOf(arm);
        return { nodes: domain.nodes || armDomain.nodes, edges: domain.edges || armDomain.edges };
      }, NEITHER);
  }
};

export const matchSubjects = (matcher: Matcher, context: RuleContext): MatchSet => {
  const nodesWhere = (keep: (id: string) => boolean): ReadonlySet<string> =>
    new Set(context.scene.nodes.filter((node) => keep(node.id)).map((node) => node.id));

  const edgesWhere = (keep: (id: string) => boolean): ReadonlySet<string> =>
    new Set(context.scene.edges.filter((edge) => keep(edge.id)).map((edge) => edge.id));

  switch (matcher.kind) {
    case "node":
      return {
        nodes: new Set(
          context.scene.nodes
            .filter((node) => matchesNode(node, matcher.where, context))
            .map((node) => node.id),
        ),
        edges: EMPTY.edges,
      };

    case "edge":
      return {
        nodes: EMPTY.nodes,
        edges: new Set(
          context.scene.edges
            .filter((edge) => matchesEdge(edge, matcher.where, context))
            .map((edge) => edge.id),
        ),
      };

    case "all": {
      // Intersection. Note what this makes of `all` over a node matcher and an
      // edge matcher: empty on both kinds, so the rule parses, validates, and
      // never fires. Neither the type system nor a schema check can see that —
      // the corpus test is the guard.
      const arms = matcher.of.map((arm) => matchSubjects(arm, context));
      return {
        nodes: nodesWhere((id) => arms.every((arm) => arm.nodes.has(id))),
        edges: edgesWhere((id) => arms.every((arm) => arm.edges.has(id))),
      };
    }

    case "any": {
      const arms = matcher.of.map((arm) => matchSubjects(arm, context));
      return {
        nodes: nodesWhere((id) => arms.some((arm) => arm.nodes.has(id))),
        edges: edgesWhere((id) => arms.some((arm) => arm.edges.has(id))),
      };
    }

    case "none": {
      const inner = matchSubjects(matcher.of, context);
      const domain = domainOf(matcher.of);

      return {
        nodes: domain.nodes ? nodesWhere((id) => !inner.nodes.has(id)) : EMPTY.nodes,
        edges: domain.edges ? edgesWhere((id) => !inner.edges.has(id)) : EMPTY.edges,
      };
    }
  }
};

/** Whether a match set names anything at all — a rule fires or it does not. */
export const isEmpty = (subjects: MatchSet): boolean =>
  subjects.nodes.size === 0 && subjects.edges.size === 0;
