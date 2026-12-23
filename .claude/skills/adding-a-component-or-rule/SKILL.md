---
name: adding-a-component-or-rule
description: How to add or change a component or a rule in the registry corpus, packages/kzkt/registry. Covers what to read first, picking an archetype rather than writing behaviour, the figures a component states and the confidence each one carries, caveats, ports and accepts, writing a rule that fires on the broken design and not on the repaired one, renaming a rule id, and the tests that guard the corpus. Use when editing a file in packages/kzkt/registry/components or packages/kzkt/registry/rules, or the schema that reads them. Not for changing what the solver does with a figure (changing-the-solver), for scenarios, or for the design file format (changing-the-file-format).
---

# Adding a component or a rule

Components and rules are YAML files in `packages/kzkt/registry/`. `scripts/build-registry.ts`
compiles them into a typed module at build time, and the solver and the rule matcher read that
module. The files are also the test corpus: keep each one valid. This skill is the procedure.
The schema's docstrings and the records hold the reasons.

## 1. Read first

- `docs/adr/008-seven-archetypes.md`. A contributor picks an archetype and sets numbers. A
  contributor never writes behaviour. An eighth archetype is an engine change: ask first.
- `docs/adr/014-escape-hatches-are-declined.md` and
  `docs/adr/015-the-registry-is-yaml-for-its-prose.md`.
- Invariants 7, 9 and 10 in `CLAUDE.md`: `accepts` ranks and never forbids, behaviour comes from
  the archetype, and a text param never reaches the solver.
- The schema and its docstrings: `packages/kzkt/src/registry/component.ts` and
  `packages/kzkt/src/registry/rule.ts`.
- `docs/reference/GLOSSARY.md` for the name of anything you add.

## 2. A component

Copy the closest file in `packages/kzkt/registry/components/` and change it.

- **Pick the archetype that behaves like the thing.** Memcached, Varnish and a CDN are all a
  `cache`. The `Archetype` enum in `component.ts` lists the seven, with one line each.
- **Write the caveats honestly.** A caveat says what the component does not do. "Does not help
  writes" teaches more per word than a paragraph of definition. `cache.yaml` is the model.
- **Each capacity figure carries a confidence tier:** `benchmarked`, `vendor-claim`,
  `rule-of-thumb` or `estimate` (`ConfidenceTier` in `component.ts`). An honest `rule-of-thumb`
  is better than a stale link. A `url` needs the day it was read, as `readOn`.
- **A provisioned component states a cost weight**, `costUnits`. A sourced weight must agree with
  the price it cites. `docs/adr/020-cost-is-units-never-currency.md` says why it is units.
- **`accepts` on a port only sorts the insertion menu.** It never blocks a connection. A
  questionable topology gets a rule finding, not a refusal.
- **A param that the solver reads names its field in `affects`**, and its range stays inside that
  field's domain. A text param has no `affects`.
- **A changed figure on a shipped component moves the solver's output.** That needs the product
  owner's sign-off: use the changing-the-solver skill.

## 3. A rule

Copy the closest file in `packages/kzkt/registry/rules/`.

- **State the finding as the user sees it.** `message` is the one line on the board. `meaning`
  says what it means for the system, in one or two sentences, and does not repeat the message.
  `howToFix` says what a person can do, in one to three sentences. Check each claim against a solve:
  an earlier text recommended a repair that made the defect worse.
- **`match` must test the defect, not something that comes with it.** A rule that fires on the
  repaired design as loudly as on the broken one gets worked around. The header of
  `tests/simulation/rule-corpus.test.ts` gives the reason. The header of `scripts/check-code-style.ts`,
  "Before adding a rule: do not encode a proxy", lists six style rules of this repository that
  failed the same way.
- **A `fix`, if the rule has one, is the rule's honest answer, and it states its kind.** `change` is
  a change that the engine works out. The preview shows what it does to the served rate, and the
  user can always apply it. `ask` is for a figure that only the user knows: the board leads to its
  field and changes nothing. Do not change the system to answer a question about a missing figure.
- **`supersededBy`** names a rule that says the same thing more strongly, so only one shows.
- **A new rule sets `introducedIn`** to the kzkt version that ships it. `kzkt check` reports the
  rule in that version and does not block on it, so a team sees it for one release before it can
  fail their build (`Rule.introducedIn` in `rule.ts`).
- **A rule that is new, or that fires on something different, gets a line in
  `packages/kzkt/CHANGELOG.md`.** A team that gates on `kzkt check` reads it there.
- **A renamed rule id keeps its old id in `packages/kzkt/src/registry/renamed-rule-ids.ts`**, so
  that an `ignore` entry in a user's `kzkt.config.yaml` still works.
- **A new clause goes in `Rule` in `rule.ts` and in `predicates.ts`**, with a case in
  `tests/simulation/rule-predicates.test.ts` and the clause list in `packages/kzkt/CHANGELOG.md`.

## 4. A check the schema cannot express

A rule that the shape of a type cannot express goes on the schema as a check. Then a bad file
fails at load, where its author sees it. See `code-style.md`, "Put A Rule The Shape Cannot Express On
The Schema". The `superRefine` on `ComponentDefinition` is the example. Each such check gets a
malformed file in `tests/fixtures/broken/`, never in the corpus: a corpus that fails to load is
not a corpus.

## 5. Tests

- `tests/registry/registry-corpus.test.ts` loads every component, and checks the policies of the corpus:
  archetype coverage, cost weights, domains. Its "a malformed component" cases read
  `tests/fixtures/broken/`.
- `tests/simulation/rule-corpus.test.ts` holds a case for each rule: a design that trips it, and the same
  design repaired by a real fix. A rule with no case fails the test.
- A new rule bumps the count in `tests/simulation/rule-corpus.test.ts`, and a rule with a threshold gets its
  near miss in `tests/simulation/rule-probes.test.ts`.
- Prefer a corpus file over a new fixture. Do not hardcode a component, a rule or a scenario
  anywhere else.
- `pnpm test` compiles the registry first, so a broken YAML file fails there. A change to a YAML
  file runs the whole suite in the pre-commit hook.
