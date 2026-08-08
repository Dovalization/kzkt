import { resolveCapacity } from "@/simulation/solver/node";

import type { Design } from "./design";
import type { Command } from "./history";
import type { ComponentDef } from "@/registry/component";
import type { Fix, NumericPredicate, Rule } from "@/registry/rule";
import type { Finding, FindingSubject } from "@/simulation/output";

/**
 * Resolves a `Rule.fix` against one subject of a fired finding into the
 * `Command`s that clear it — more than one only when a single subject needs
 * more than one field changed, which the leader bound forces on a sharded
 * datastore (`docs/MILESTONE-13.md`): `replicas` alone cannot clear
 * `utilisation` past `shardCount × rpsPerReplica` no matter how high it
 * goes, so the fix raises `shardCount` too.
 *
 * Deliberately narrow: only `replicas` on a node and `mode`/`fanout`/
 * `timeoutMs` on an edge are wired, because those are the only fields the
 * six rules with a `fix` name as of `docs/MILESTONE-12.md`. A fix naming
 * anything else throws rather than guessing a `Command` shape for it — the
 * same posture `kubernetes-import`'s `componentIdFor` already takes toward a
 * resource it cannot confidently map.
 *
 * Pure and headless, matching `diff.ts`'s own precedent one file over:
 * nothing here calls `solve()` or `evaluateRules` — the caller already has a
 * fired `Finding` in hand, and only needs the `Command`s that would clear
 * it. `resolveCapacity` is the one exception to "no solver import" — it
 * resolves a node's DECLARED capacity from its params, the identical pure
 * lookup `matchesNode` already does for every solved-state predicate, never
 * a `solve()` call. `docs/MILESTONE-13.md`'s `capacitySearch` kind will be
 * the first to break "no `solve()` call" — not yet wired.
 */

const parseFieldPath = (field: string): { endpoint?: "from" | "to"; bareField: string } => {
  if (field.startsWith("from."))
    return { endpoint: "from", bareField: field.slice("from.".length) };
  if (field.startsWith("to.")) return { endpoint: "to", bareField: field.slice("to.".length) };
  return { bareField: field };
};

/**
 * The raw predicate `match` already states for `field` — read once and used
 * for two things: computing the clearing value, and (for `mode`, which
 * carries no numeric boundary) knowing what the "other" value even is.
 *
 * Only meaningful when a fix's clearing value is derived from `match`
 * itself (Tier 1a). A Tier 1b fix's `field` (`timeoutMs`) deliberately does
 * not appear in `match` at all — the rule states `hasTimeout: false`, a
 * presence check on a different field name — so this is never called for
 * those two rules; `resolveFix` reads `fix.valueFrom` instead.
 *
 * `Record<string, unknown>` rather than a typed lookup because `field` is an
 * author-supplied string, not a literal this function knows ahead of time —
 * the same dynamism `EdgePredicate`'s own shape does not need, since a rule
 * writes `mode: sync` directly rather than through a path.
 */
const predicateValueFor = (rule: Rule, field: string): unknown => {
  const { match } = rule;
  const { endpoint, bareField } = parseFieldPath(field);

  if (match.kind === "node") {
    if (endpoint) {
      throw new Error(
        `resolveFix: "${rule.id}" is node-kind, so "${field}" cannot name an edge endpoint`,
      );
    }
    return (match.where.node as Record<string, unknown>)[bareField];
  }

  if (match.kind !== "edge") {
    throw new Error(
      `resolveFix: "${rule.id}"'s match is a "${match.kind}" composition — fixes are not resolved through all/any/none yet`,
    );
  }

  const edgeWhere = match.where.edge as Record<string, unknown>;
  if (!endpoint) return edgeWhere[bareField];

  const endpointPredicate = edgeWhere[endpoint] as { node?: Record<string, unknown> } | undefined;
  if (!endpointPredicate?.node) {
    throw new Error(
      `resolveFix: "${rule.id}"'s match states no "${endpoint}" clause to read "${field}" from`,
    );
  }
  return endpointPredicate.node[bareField];
};

/**
 * The boundary on the non-matching side of a predicate `match` already
 * states — never a guess, and never a value invented beyond what the rule
 * itself already committed to. Only `eq`/`gt` exist across every fix shipped
 * so far; anything else is a rule this mechanism was never taught to clear,
 * and it says so rather than picking a boundary that might not.
 */
const clearingNumericValue = (value: unknown, field: string): number => {
  const bounds: NumericPredicate =
    typeof value === "number" || (typeof value === "object" && value !== null)
      ? (value as NumericPredicate)
      : (() => {
          throw new Error(
            `resolveFix: "${field}" is not a NumericPredicate in this rule's own match`,
          );
        })();

  const asComparison = typeof bounds === "number" ? { eq: bounds } : bounds;
  if (asComparison.eq !== undefined) return asComparison.eq + 1;
  if (asComparison.gt !== undefined) return asComparison.gt;

  throw new Error(
    `resolveFix: "${field}"'s predicate isn't a shape this mechanism can clear yet (only eq/gt are handled)`,
  );
};

/**
 * The one value source Tier 1b needs — the edge's `to` node's own DECLARED
 * `serviceTimeMs`, never solved state. A saturated callee's SOLVED p99 is
 * exactly what this rule fires on, so deriving a protective timeout from it
 * would set the bound to "however slow it is while broken." The declared
 * number — `resolveCapacity`'s pure resolution of the component default
 * against the node's own params, the identical lookup a solved-state
 * predicate never touches — is the callee's healthy latency, independent of
 * current load. `docs/MILESTONE-12.md`'s step 0 has the full reasoning for
 * why this replaced the solved-p99 idea the doc first proposed.
 */
const calleeServiceTime = (
  valueFrom: Extract<NonNullable<Fix["valueFrom"]>, { kind: "calleeServiceTime" }>,
  rule: Rule,
  subject: FindingSubject,
  design: Design,
  components: ReadonlyMap<string, ComponentDef>,
): number => {
  if (subject.kind !== "edge") {
    throw new Error(
      `resolveFix: "${rule.id}"'s calleeServiceTime value source needs an edge subject`,
    );
  }
  const edge = design.edges.find((candidate) => candidate.id === subject.id);
  if (!edge) {
    throw new Error(`resolveFix: edge "${subject.id}" named by the finding is not in this design`);
  }
  const callee = design.nodes.find((candidate) => candidate.id === edge.to.node);
  if (!callee) {
    throw new Error(
      `resolveFix: "${rule.id}"'s callee node "${edge.to.node}" is not in this design`,
    );
  }

  const resolved = resolveCapacity(callee, components.get(callee.component));
  return Math.round(resolved.serviceTimeMs[valueFrom.percentile] * valueFrom.margin);
};

/** The node or edge a fix actually mutates, resolved from one subject of the
 *  fired finding rather than from the rule in the abstract — the same
 *  subject named in `Finding.subjects`. */
const resolveMutationTarget = (
  rule: Rule,
  subject: FindingSubject,
  design: Design,
  field: string,
): { kind: "node"; nodeId: string } | { kind: "edge"; edgeId: string } => {
  const { endpoint } = parseFieldPath(field);

  if (rule.match.kind === "node") {
    if (subject.kind !== "node") {
      throw new Error(`resolveFix: "${rule.id}" is node-kind but its finding named an edge`);
    }
    return { kind: "node", nodeId: subject.id };
  }

  if (subject.kind !== "edge") {
    throw new Error(`resolveFix: "${rule.id}" is edge-kind but its finding named a node`);
  }
  if (!endpoint) return { kind: "edge", edgeId: subject.id };

  const edge = design.edges.find((candidate) => candidate.id === subject.id);
  if (!edge) {
    throw new Error(`resolveFix: edge "${subject.id}" named by the finding is not in this design`);
  }
  return { kind: "node", nodeId: endpoint === "from" ? edge.from.node : edge.to.node };
};

export const resolveFix = (
  rule: Rule,
  subject: FindingSubject,
  design: Design,
  components: ReadonlyMap<string, ComponentDef>,
): readonly Command[] => {
  const { fix } = rule;
  if (!fix) throw new Error(`resolveFix: "${rule.id}" declares no fix`);

  const target = resolveMutationTarget(rule, subject, design, fix.field);
  const { bareField } = parseFieldPath(fix.field);

  if (target.kind === "node") {
    if (bareField !== "replicas") {
      throw new Error(
        `resolveFix: "${rule.id}" fixes node field "${bareField}", which resolveFix cannot build a command for yet`,
      );
    }
    // `undefined` is Tier 1a: the clearing value comes straight off this
    // rule's own `match` boundary. The three `docs/MILESTONE-13.md` kinds
    // name a real mechanism each, none built yet — an honest "not yet
    // wired" rather than falling through to a Tier 1a read that would
    // silently ignore the authored `valueFrom` and compute the wrong number.
    if (fix.valueFrom !== undefined) {
      throw new Error(
        `resolveFix: "${rule.id}" fixes "replicas" from a "${fix.valueFrom.kind}" value source, which resolveFix cannot build a command for yet`,
      );
    }
    const rawPredicateValue = predicateValueFor(rule, fix.field);
    return [
      {
        op: "setReplicas",
        nodeId: target.nodeId,
        replicas: clearingNumericValue(rawPredicateValue, fix.field),
      },
    ];
  }

  if (bareField === "mode") {
    const rawPredicateValue = predicateValueFor(rule, fix.field);
    if (rawPredicateValue !== "sync" && rawPredicateValue !== "async") {
      throw new Error(`resolveFix: "${rule.id}" states a non-mode value for "mode"`);
    }
    return [
      {
        op: "patchEdge",
        edgeId: target.edgeId,
        patch: { mode: rawPredicateValue === "sync" ? "async" : "sync" },
      },
    ];
  }

  if (bareField === "fanout") {
    const rawPredicateValue = predicateValueFor(rule, fix.field);
    return [
      {
        op: "patchEdge",
        edgeId: target.edgeId,
        patch: { fanout: clearingNumericValue(rawPredicateValue, fix.field) },
      },
    ];
  }

  if (bareField === "timeoutMs") {
    if (!fix.valueFrom) {
      throw new Error(
        `resolveFix: "${rule.id}" fixes "timeoutMs" but declares no valueFrom to compute it from`,
      );
    }
    if (fix.valueFrom.kind !== "calleeServiceTime") {
      throw new Error(
        `resolveFix: "${rule.id}" fixes "timeoutMs" from a "${fix.valueFrom.kind}" value source, which resolveFix cannot build a command for yet`,
      );
    }
    return [
      {
        op: "patchEdge",
        edgeId: target.edgeId,
        patch: { timeoutMs: calleeServiceTime(fix.valueFrom, rule, subject, design, components) },
      },
    ];
  }

  throw new Error(
    `resolveFix: "${rule.id}" fixes edge field "${bareField}", which resolveFix cannot build a command for yet`,
  );
};

/**
 * `resolveFix` for every subject one finding names, as the single `Command`
 * applying "the fix" for that finding actually is.
 *
 * A finding names several subjects when a rule fires on more than one node
 * or edge at once (`findings-pipeline.ts`'s own "a rule firing on four edges
 * marks all four") — the claim is one rule, not one subject, so the fix is
 * one history entry too, wrapped in `batch` rather than applied as N
 * separate edits a single undo would only half reverse. Flattened before
 * deduplicating, not just mapped: `resolveFix` itself returns more than one
 * `Command` for a single subject when the leader bound forces both
 * `replicas` and `shardCount` to move (`docs/MILESTONE-13.md`), and those
 * belong in the same flat, deduplicated list a two-subject finding already
 * produces — not nested inside it. `cache.single-instance` firing on two
 * edges out of the same under-replicated cache resolves to the identical
 * `setReplicas` twice, and applying it once is the honest description of
 * what happened.
 */
export const resolveFixForFinding = (
  rule: Rule,
  finding: Pick<Finding, "subjects">,
  design: Design,
  components: ReadonlyMap<string, ComponentDef>,
): Command => {
  const seen = new Set<string>();
  const commands = finding.subjects
    .flatMap((subject) => resolveFix(rule, subject, design, components))
    .filter((command) => {
      const key = JSON.stringify(command);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

  const [only, ...rest] = commands;
  if (!only) throw new Error(`resolveFixForFinding: "${rule.id}"'s finding named no subjects`);
  return rest.length === 0 ? only : { op: "batch", label: rule.title, commands };
};
