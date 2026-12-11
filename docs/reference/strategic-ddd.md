# Strategic DDD

Companion to `CLAUDE.md`, which describes the stack and the invariants. That document says
what the rules are; this one names the **bounded contexts**, classifies the **subdomains**
so modelling effort lands where it matters, draws the **context map**, and fixes the
**ubiquitous language**. The shape on disk is in `CLAUDE.md` under Layout; the boundaries
are enforced in `eslint.config.ts`.

Adopted 2026-08-05, replacing a layer split (`engine/`, `lib/`, `store/`, `interaction/`)
that had stopped describing its own contents — `engine/` was 23 files of which 12 were
board geometry, and `lib/` was six unrelated things in twelve files.

---

## Bounded contexts

**Four of them live in the package now.** Phase 22 moved Simulation, Design, Scenario and
Registry under `packages/kzkt/`, which was the licence boundary until ADR-041 put every file
under Apache-2.0. It stays as the engine that the CLI ships. The contexts did not change;
their home did.

| Context          | Home                           | Responsibility                                                                              |
| ---------------- | ------------------------------ | ------------------------------------------------------------------------------------------- |
| **Simulation**   | `packages/kzkt/src/simulation` | Closed-form propagation, the fixed point, per-segment load, derivations, rules and findings |
| **Design**       | `packages/kzkt/src/design`     | The document: nodes, edges, commands, undo, diff, canonical form, integrity, the format     |
| **Scenario**     | `packages/kzkt/src/scenario`   | Problems, starters, SLOs, the withholding gate, attempts                                    |
| **Registry**     | `packages/kzkt/src/registry`   | Contributed YAML compiled to a typed module; the contributor contract                       |
| **Board**        | `src/board`                    | The spatial model — projection, picking, geometry — and the gestures over it                |
| **Render**       | `src/render`                   | Pixi. Draws a fully-resolved view state and nothing else                                    |
| **Git provider** | `src/git-provider`             | GitHub and GitLab: identity, connections, and the repositories that an installation grants  |
| **Workspace**    | `src/workspace`                | Repositories on the user's own disk: the working tree, the history, the working copy        |

`board/` looks like it belongs in the package and does not: it is pure and fenced, but it
is canvas geometry, and a CLI has no camera.

Each context owns its model **and its schema**. There is no shared schema folder and no
barrel: `Design` comes from `kzkt/design/design`, `ComponentDefinition` from
`kzkt/registry/component`, `SolveResult` from `kzkt/simulation/output`. An import naming
three of them is three lines, and that is the point — it shows a reach across three
contexts that a single barrel import concealed.

Plus `shared/` (not a context — what contexts stand on), `components/` (all React) and
`app/` (Next routes).

### Render is a context, not an adapter of Board

`BoardViewState` states the contract in its own comments: the registry is _"handed in, never loaded here"_; the renderer _"never calls
`solve()` itself, so a fixture can draw a saturated board without one"_; it _"must not hold
a second opinion about which finding matters most — the layer that owns the document
resolves it, the renderer draws what it is handed."_

Swappable by design, with its own doc (`docs/reference/pixi-notes.md`), its own lint rule (BD001) and
its own two-mode machinery — dirty-set while editing, ticker while simulating. Board keeps
the spatial _model_; Render is a different technology consuming a published language.

### `shared/` — three folders, each with a test

A file belongs in one only if it passes that folder's test.

| Folder         | Test                                           | Holds                                                        |
| -------------- | ---------------------------------------------- | ------------------------------------------------------------ |
| `shared/lib`   | Carries _this app's_ vocabulary                | `colours`, `component-icons`, `format`, `initials`, `motion` |
| `shared/utils` | Could be lifted into another project unchanged | `result`, `cn`                                               |
| `shared/infra` | Talks to the outside world                     | `env`, `auth`, `auth.config`, `sso`, `dev-sign-in`           |

`lib` and `utils` are pure and importable from any context. `infra` is not, and the fence
says so rather than a comment.

`NodeStatus` is the interesting case. It lives in the engine's shared kernel, `packages/kzkt/src/primitives.ts`. It is solver output, so
Simulation looks like its home — but the rule language matches on it, and that language is
Registry. A word two contexts must agree on is the definition of a shared kernel; putting
it in either would make the other import a context it has no business knowing.

---

## Subdomain distillation

Not every context earns the same modelling investment. Spending the effort on the core and
keeping the generic parts thin is the point of naming them.

**Core — the competitive reason this exists:**

- **The solver.** Closed-form propagation plus a fixed point, load as a per-segment vector, a
  `Derivation` per node. Invariant 1 (purity) is what makes run history, design diff and the
  solve cache possible. _"Watch it saturate"_ is the product.
- **The rule engine.** What turns numbers into claims — the matcher, the corpus, the
  ranking. A finding says a store is a hot partition, which no amount of utilisation
  percentage does.

**Supporting — necessary, ours, not the edge:** Design (the document and its command
history), Board (the spatial model), Render (bespoke enough not to be generic — square-on
projection, depth carrying no information, two render modes), Scenario.

**Generic — keep thin, do not over-model:** registry _loading_ (a YAML parse), persistence
(a git repository, in IndexedDB), auth (Auth.js), `shared/utils`.

> The registry _schema_ is not generic — invariant 9 lives there, and it is why contributors
> set numbers and never write behaviour. The registry _loader_ is. Keep the distinction:
> the first deserves argument, the second deserves none.

Rule of thumb: invariants and rich types belong to the core. Generic contexts stay as plain
functions over plain data. Resisting the urge to DDD everything is part of the design.

---

## Context map

```
  Registry ══ published language (ComponentDefinition, Rule) ══► Simulation
     │            dependency inversion: defs arrive as        │
     │            arguments; the solver never loads them      │ SolveResult
     ▼                                                        ▼
  generated.ts        Design ──── SolveInput ────────────► Simulation
                         │                                    │
                         │        Scenario ── pins Workload
                         │           ▲ SLO readings            │
                         ▼           │                         ▼
                       Board (spatial model: projection, picking)
                         │
                         │  BoardViewState — published language,
                         │  fully resolved, one way, no back-channel
                         ▼
                      Render (Pixi)  ← conformist, downstream, swappable

  components/  ─── reads every context, is read by none ───►
```

- **Published language ×2.** `ComponentDefinition` and `Rule` are the contributor contract — a
  malformed file fails at build naming the file and the field. `BoardViewState` is the
  renderer's.
- **Dependency inversion, already present before this was named.** `solve(input, { components })`.
  The engine never loads the registry; definitions arrive as arguments, which is what lets a
  test solve against a fixture registry and a fixture draw a saturated board.
- **Conformist.** Render takes the view state as given and never pushes back. It holds no
  second opinion about ranking, never solves, never reads a store.
- **Customer–supplier.** Scenario is the customer of Simulation: it pins the workload and
  grades `SolveResult`; it never computes a number. `engine/slo.ts` became `scenario/slo.ts`
  for exactly this reason.
- **Shared kernel.** `kzkt/primitives` — `Unit`, `NodeStatus`, `NumericValue` and `SchemaFileBase`.
- **One word, two contexts: `Repository`.** Git provider's is a remote ADDRESS —
  `{ gitProvider, host, projectPath }`, enough to ask a provider for something. Workspace's
  is a repository that EXISTS, on a disk, with objects and refs — `{ id, name, remote? }`.
  Neither is a subset of the other and neither should be widened to cover both: a file
  needing both aliases one of them, which is what a context boundary costs and is cheaper
  than a `Repo` abbreviation that hides the fact two models met. Translation happens in
  `components/canvas/repository-binding.ts`, which is the only place that holds both.

### One dependency the move made visible

`DesignDiff` was declared in the solver's output file and is a statement about two
documents. Moving it to `design/diff.ts` did not create a dependency — its `impact` field
has always carried `SolveResult["system"]` and a `Workload` — it made the existing one
an import instead of a shared file. Design depends on Simulation, deliberately and visibly.

---

## Ubiquitous language

One term, one meaning. Several of these were renamed once already; the rename is recorded
so the old word is not reintroduced by someone reading older code.

| Term                | Meaning                                                                                                                                                    |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Design**          | The document the user authors — nodes, edges, params. Was `Scene` until 2026-08-05.                                                                        |
| **Scene**           | A screen you are on: menu, draft, scenario, design. Never the document.                                                                                    |
| **Draft**           | The anonymous local design at `/draft`. Not "sandbox".                                                                                                     |
| **Scenario**        | A problem: brief, requirements, workload, SLOs, and optionally a starter.                                                                                  |
| **Starter**         | The system a scenario hands you, already running and already misbehaving. `ScenarioDesignStarter`. Absent means the board opens on the entry node alone.   |
| **Attempt**         | One submission of a scenario: a design, its workload, its traffic factor, a timestamp. **Never a result** — `solve()` is pure, so it re-derives.           |
| **Archetype**       | One of seven behaviours the solver implements. Contributors set numbers; they never write behaviour (invariant 9).                                         |
| **Component**       | A contributed `ComponentDefinition` — what a block _is_. Not a React component, which is why React lives in `components/` and this does not.               |
| **Rule**            | A contributed static check over a design and its solve. Produces a **Finding**.                                                                            |
| **Finding**         | What a rule says about a design. Ranked, and withheld inside an unsubmitted scenario.                                                                      |
| **Derivation**      | The solver's working for one node — equation, named terms, contributing edges. Not just the answer.                                                        |
| **Workload**        | The load pinned to a solve. Not part of the design (invariant 4) and not part of the scenario either.                                                      |
| **Traffic segment** | One stream within a workload, with a `kind` of read or write. An open set; rules key on `kind`, never on `id`.                                             |
| **Traffic factor**  | The slider. Multiplies share-based segments and leaves absolute ones alone.                                                                                |
| **SLO / Objective** | A checkable threshold the quest log grades live. Distinct from a **Requirement**, which is prose and is never ticked.                                      |
| **Fixed point**     | Where the retry loop settles. `SolveStatus` says whether it got there.                                                                                     |
| **Amplification**   | Attempted calls over base calls on an edge. `1` is a call tried once.                                                                                      |
| **Skew penalty**    | How many times over an even key would out-serve this one. Pairs with `utilisation` to ask about the gap.                                                   |
| **Model limit**     | Something the solver ignores on every design, forever. Printed where it is relevant, never in the findings list.                                           |
| **Confidence tier** | `rule-of-thumb` / `estimate` / `measured` on a capacity number. Required — an uncited number fails the build.                                              |
| **Design path**     | A design's identity: its file path without `.design.yaml`. `systems/checkout.design.yaml` is the design `systems/checkout`. `docs/reference/FORMAT.md` §3. |
| **Workspace**       | A set of repositories somebody works across — VS Code's sense of the word, not a screen. One filesystem, one directory per repository.                     |
| **Working tree**    | The files of a repository as they are on disk. Never shortened to "tree": a **tree** in git is an object type, and this context talks about both.          |
| **Working copy**    | A local repository standing in for a remote one. Invariant 12's word — "a working copy and its remote are ONE home, not two".                              |
| **Change**          | One path that differs between the working tree and the last commit: added, modified or deleted. Never "diff", which means the design comparison.           |
| **Home**            | Where a design lives: its repository (invariant 12). A working copy and its remote are one home, not two.                                                  |

### Cross-boundary term alignment

Where a concept drifted into two names, the canonical form is:

| Concept                        | Canonical             | Avoid                                                              |
| ------------------------------ | --------------------- | ------------------------------------------------------------------ |
| The document the user authors  | `Design`              | `Scene` (means a screen), `Document` (means nothing in particular) |
| A scenario's starting topology | `starter`             | `seed` (already means "a fresh empty design")                      |
| The compressed-URL export      | `share-link.ts`       | `share.ts` (reads as a verb, and sits next to `shared/`)           |
| A repository, in Workspace     | `Repository`          | `Repo` (an abbreviation this codebase does not use anywhere else)  |
| How something ended, as a word | `Status`              | `Outcome` — a synonym of `Result`, and both were in use            |
| What an action answered        | `Result`              | `Outcome`; and never `.outcome` as its discriminant — use `kind`   |
| The load pinned to a solve     | `Workload`            | `WorkloadInput` (the suffix said nothing the glossary did not)     |
| A contributed block definition | `ComponentDefinition` | `ComponentDef` (spelled out, like every other word here)           |
| A repository's files on disk   | `working tree`        | `tree` (a git object type), `workdir` (isomorphic-git's spelling)  |
| Shared, non-context code       | `shared/`             | `lib/` (was a grab-bag; the name invites another)                  |
