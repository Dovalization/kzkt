/**
 * System Design Canvas — core schema
 * v0.1 — draft
 *
 * Four schema files — three contributed registry entries and one design the
 * user authors — all serialisable, all diffable, none containing renderer
 * state:
 *
 *   ComponentDef  what a block IS          (contributed, data-only)
 *   Rule          a static check            (contributed, data-only)
 *   Scenario      a problem + workload      (contributed, data-only)
 *   Design         the user's design         (authored in the app)
 *
 * The engine ships with none of these hardcoded. Adding "Elasticsearch"
 * or "Design Dropbox" is a pull request against a folder, not a code change.
 *
 * ── Where Zod stops ──────────────────────────────────────────
 *
 * Everything except `solver-output` is parsed from outside the process —
 * contributor YAML, IndexedDB, a stranger's share link — so it is defined as a
 * Zod schema and the TypeScript type is inferred from it. The schema is
 * canonical; there is no hand-written type to drift from it.
 *
 * `solver-output` is never parsed. `solve()` is pure, so results are re-derived
 * rather than stored and never cross a boundary in either direction. Those stay
 * plain interfaces: they erase at build time, which keeps `solve/` free of a
 * runtime import, and `Derivation` in particular is emitted per node per solve
 * with a live ticker running.
 *
 * ── One file, then eight ─────────────────────────────────────
 *
 * This was a single 1,200-line module, deliberately, so that README and
 * `docs/SCHEMA.md` could point at one place and be right. They still can: this
 * barrel is that place, and `@/engine/schema` still means what it meant.
 *
 * What changed is that the dividers inside that file became the folder. They
 * were already load-bearing — every one of them marked a boundary a reader had
 * to hold in their head — and the split turns each into something the compiler
 * checks: `rule` can reach `design`, `design` cannot reach `rule`, and the
 * ordering that used to be a convention about where to type is now an import
 * graph. `solver-output` importing nothing but types is the one that matters
 * most, and it is now visible in four lines at the top of that file rather than
 * implied by a comment 900 lines up.
 *
 * Three names that were module-private are now visible here — `SchemaFileBase`, `byClass`
 * and `componentDefBase` — because a sibling module needs each and `export *`
 * does not discriminate. They are construction material rather than document
 * vocabulary: nothing outside this folder should reach for them, and an
 * explicit re-export list to enforce that would be forty names to forget one of.
 */

export * from "@/design/design";
export * from "@/design/history";
export * from "@/design/share-link";
export * from "@/registry/component";
export * from "@/registry/rule";
export * from "@/scenario/scenario";
export * from "@/shared/lib/primitives";
export * from "@/simulation/output";
export * from "@/simulation/workload";
