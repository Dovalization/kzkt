---
name: changing-the-file-format
description: How to change what a design file says or how it is written — a field, a key, a value, the canonical form, the version line, or the kzkt.config.yaml keys — without breaking a team whose CI reads it. Covers what to read first, how to tell whether a change is a format change, the version rules, the canonical form, the golden files, and the changelog. Use when editing packages/kzkt/src/design/format, canonical-form.ts, the Design schema, the CLI's config, or a name that a file or an exported module carries. Not for solver figures (changing-the-solver) or registry YAML that never leaves the package.
---

# Changing the file format

A design file is public API. Someone else's CI reads it with a pinned `kzkt`, and a file written
by this app has to stay readable there. `docs/reference/FORMAT.md` is normative: where this skill
and FORMAT disagree, FORMAT is right, and the skill is wrong.

## 1. Read first

- `docs/reference/FORMAT.md`, at least its conformance language, §4 (rules the whole file
  obeys), the section for the part you change, §8 (versioning) and §11 (the compatibility
  promise).
- `docs/reference/SCHEMA.md` for how the types work and why.
- Invariants 3, 5 and 11 in `CLAUDE.md`: design params are sparse, layout is a sidecar, and
  `layout` stays out of the canonical form.
- `packages/kzkt/CHANGELOG.md`, for how a change is told to a team that gates on `kzkt check`.

## 2. Is it a format change?

It is, if it changes what a file holds or the bytes a writer produces for the same design:

- a field, a key, a value or its meaning, in `packages/kzkt/src/design/design.ts` or
  `packages/kzkt/src/design/format/`;
- key order, number formatting, quoting, or the sort of a map (FORMAT §4);
- `packages/kzkt/src/design/canonical-form.ts` (section 5 below).

A rename in the code is not a rename in the file. The two are mapped in `format/document.ts`, and
renaming a key in the file is a format change with everything below. A format error reports a
path in the file's own keys (`format/positions.ts`, `format/text.ts`), so it must spell the
file's keys, not the code's names.

## 3. The version rules

FORMAT §8.1 has the four rules, and §8.2 and §11 the reasons. In short, for a change:

- An addition bumps the version. The new field gets its `Since` entry in FORMAT §5, §6 or §7, and
  that table is append-only.
- A writer emits the lowest version that can express what the document holds (§8.2). Add the
  clause for the new version to the writer in `format/document.ts`; it tests the highest version
  first.
- An older version migrates. Add a pure function to the chain in `format/migrate.ts`. A migration
  is never removed, and it is never silent: the reader reports that it migrated, and from which
  version.
- A newer version than the build knows fails by name, before schema validation
  (`UnsupportedVersionError`).
- A field, once released, is never repurposed. Removing one is a migration, shipped first.

## 4. Sparse and generated content

- Never write a resolved default into a design. A param is in the file only if the user set it.
- `layout` is generated content and a sidecar: deleting it must leave a valid design that solves
  (FORMAT §1, §6). Nothing that the solver reads may live there.

## 5. The canonical form

`packages/kzkt/src/design/canonical-form.ts` is what the diff and the solve cache compare. Treat
a change to it as a format decision: it changes what every stored design compares as.

- `layout` and `routes` stay out of it, so a drag changes nothing that compares.
- Arrays of id-bearing elements are sorted, so a reorder is not a change.
- A non-finite number throws rather than compares inconsistently.

Whether the CLI and the app agree on it is still open: see "Canonicalisation across independent
implementations" in `CLAUDE.md`.

## 6. Checks on the schema

A rule that the shape of a type cannot express goes on the schema as a check, so that it fails
when a file loads, where the author sees it, and not only in a test. The pattern is the
`superRefine` on `ComponentDefinition` in `packages/kzkt/src/registry/component.ts`.

## 7. Tests

- `tests/format/golden.test.ts` writes every corpus design out and compares it with the files in
  `tests/format/golden/`. A format change shows as a diff there, which is the point: read every
  changed line. Regenerate only after a deliberate change, with the command in the test's header.
- `tests/format/maximal.ts` states every optional field. Add a new field to it, or no round trip
  covers it.
- `tests/format/migrate.test.ts` covers the chain, `document.test.ts` the round trip, and
  `checks.test.ts` the checks.
- The registry under `packages/kzkt/registry/` is the corpus. Keep it valid
  (`tests/registry-corpus.test.ts`).

## 8. The changelog

Add a line to `packages/kzkt/CHANGELOG.md` for anything that a team gating on `kzkt check` would
see: a format change, a refusal, a rule that fires differently, and a renamed export. The package
exports `kzkt/design/*`, `kzkt/registry/*`, `kzkt/scenario/*` and `kzkt/simulation/*` by pattern
(`packages/kzkt/package.json`), so an exported name anywhere under those folders is public, a
solver module's included.

## 9. `kzkt.config.yaml`

`CliConfig` in `packages/kzkt/src/cli/config.ts` is a strict object: an unknown key is refused
and named. The file has no `schema:` line. Add one the day a config change is breaking — a key
renamed, or its meaning changed — because that is when a refusal can no longer tell a typo from a
key that needs a newer `kzkt`. Not before.

## 10. Registry files are not the format

Components, rules and scenarios compile into the package (`scripts/build-registry.ts`), so no
user writes one, and the package version is their boundary. Their `kzkt/component@1` literal is
right for a file that ships inside the build that reads it. That changes only if users can author
registry files.
