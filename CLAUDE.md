# CLAUDE.md

This file holds what must hold in every session. A procedure is in a skill under
`.claude/skills/`, and a reason or a piece of history is in its decision record or phase
record. Each statement has one home.

## What this is

A canvas where you assemble a system from ready-made components — app servers, caches,
databases, queues, proxies — connect them, and then **run it**. Turn traffic up and watch what
saturates, what queues, what cascades.

It is a tool for **real systems**, not interview practice. Copy, defaults and examples
read like a tool for a team that runs something, not a study aid.

**It sizes to the accuracy of the numbers it is given.** On registry defaults it reasons —
ratios, orderings, what gives way first. Supply measured figures and the same arithmetic
sizes. For some figures the error is a single-digit percent. For others it is much larger, in
both directions: `docs/reference/MODEL.md` §10.2 gives the largest known error of each figure,
and §10.4 says where the single digit holds (ADR-006). `provenance` on a node's params says
which figures rest on measured data, so the claim is per figure.

Congestion is Kingman on Erlang-C, and `docs/reference/MODEL.md` §2 is canonical for it. At a
utilisation from 0.5 to 0.95, the old M/M/1 factor gave a p99 100% to 1,900% high, and this one
gives −0.2% to +41% (§2.1). The known errors left, several of them in the unsafe direction, are
the live list in §8.

**Do not let the UI imply more than the model says.** Overclaiming loses an engineering team
permanently the first time they check a number against reality.

## Documents

| File                              | Authority                                                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `docs/reference/strategic-ddd.md` | **Canonical for structure.** Contexts, subdomains, context map.                                                                |
| the context folders               | **Canonical for the schema.** Each context owns its types; there is no barrel.                                                 |
| `docs/reference/GLOSSARY.md`      | **The naming authority.** One name for each value, and the rules for a new name.                                               |
| `docs/reference/SCHEMA.md`        | How the schema works and why. Read before changing the types.                                                                  |
| `docs/reference/FORMAT.md`        | **The file format, normatively.** Public API.                                                                                  |
| `docs/reference/MODEL.md`         | **Canonical for what the solver models, and why.** Read before touching the solver.                                            |
| `docs/reference/UI.md`            | **Canonical for how KZKT looks and behaves.** §7 is placement, and its "Where today's board disagrees" is where today differs. |
| `docs/reference/JOURNEYS.md`      | What a user must be able to do. §6 is where today differs.                                                                     |
| `docs/reference/DOCS.md`          | **Canonical for how to write and keep a doc.**                                                                                 |
| `code-style.md`                   | TypeScript, React and Next conventions. Binding, not aspirational.                                                             |
| `docs/reference/pixi-notes.md`    | Pixi v8 traps found here. Not an API reference — use `context7`.                                                               |
| `ROADMAP.md`                      | **Sequencing and status.** It indexes `docs/roadmaps/`, one record per phase.                                                  |
| `docs/evidence/`                  | Working notes and measurements. Not decisions. Its README says what came of each.                                              |

**`docs/adr/` records decisions and the reasoning behind them**, including what was considered
and rejected. If something looks arbitrary, check there before changing it. Do not relitigate a
settled decision without saying so, and when you do, supersede the record rather than editing it
into agreement.

## Skills

Each skill loads when its description matches the task.

| Skill                        | For                                                                         |
| ---------------------------- | --------------------------------------------------------------------------- |
| `checking-a-change`          | What each check covers, the tests no check finds, looking at the app        |
| `changing-the-solver`        | A change to the solver, a figure that moves, speed. It reads MODEL.md first |
| `changing-the-file-format`   | A change to what a design file says or how it is written                    |
| `working-on-the-board`       | The canvas, the renderer, stories, and driving the board                    |
| `adding-a-component-or-rule` | The registry: components, rules and scenarios                               |
| `writing-docs`               | A doc in `docs/`, its header, its language, how to edit MODEL.md            |
| `writing-a-decision-record`  | A new ADR, or one that supersedes another                                   |

Load `checking-a-change` with every change, beside any other skill that matches: it holds what no check covers, including looking at the running app.

## Invariants

These are cheap to honour now and expensive to retrofit. Violating one is not a style
disagreement, it's rework.

1. **`solve()` is pure.** Same input, same output. No clock, no ambient state, no unseeded RNG.
   Run history, diff and the solve cache all depend on this.
2. **Load propagates as a per-request-class vector**, never a scalar. Scalar to vector is the one
   retrofit that touches every line of the solver.
3. **Design params are sparse.** Only what the user touched. Never write a resolved default into
   a design.
4. **Workload is not part of the Design.** It's a pinned input to `solve()`.
5. **Layout is a sidecar.** Deleting `design.layout` entirely must leave a valid, simulable
   design. No renderer state in the semantic model — no sprite coords, no pixel offsets, no
   z-order. Paint order (`LayoutHint.layer`) lives in the sidecar too: never express it by
   reordering `design.nodes`, because the canonical form sorts that array and a diff would not
   see the change. `docs/roadmaps/17-presence.md`
6. **Every design is always simulable.** No required fields, no validation gates, no "configure
   this node before continuing." Incompleteness lowers confidence, never availability.
7. **`accepts` ranks, never forbids.** It sorts the insertion menu. It must not block a
   connection. Questionable topologies get a Rule finding, not a hard stop.
8. **All mutations are serialisable `Command`s.** Undo, diff and run history are one mechanism.
9. **Component behaviour is archetype-driven.** Contributors set numbers; they never write
   behaviour. Adding an eighth archetype is an engine change and should be rare.
10. **Text params never reach the solver.** They're for the language layer. Keeping that boundary
    sharp is what stops LLM plausibility leaking into the numbers.
11. **`layout` stays out of the canonical form**, so moving a node does not change what a design
    compares as. Arrays of id-bearing elements are sorted there too. The content hash this
    invariant once named is gone (ADR-004).
12. **No Design data on a KZKT server, and a design in this browser needs no account.**
    `proxy.ts` gates every route except the exact shapes in `src/proxy-exemptions.ts`.

    **Two homes in this browser, and neither needs an account** (ADR-047). "Shared in this
    browser", at `/designs/local/public/<design>`, is open to anybody on the browser profile: a
    visitor's designs and every scenario attempt go there. "My local designs", at
    `/designs/local/<login>/<design>`, opens only for its signed-in account, and its files are
    encrypted at rest with a key that only a signed-in session gets. That protects them from a
    reader of the profile who is signed out, not from one who has the session. The scene
    decides what is kept, never an `isSignedIn` flag.

    **A design's durable home is its repository**, or this browser when it has no remote. A
    design with a remote still passes through the git proxy in transit. A working copy and its
    remote are ONE home, not two: nothing other than git keeps them in step.

    A workspace is durable in ONE browser — no sync, no sharing, no recovery from a cleared
    profile. So `requestPersistentStorage` returns a refusal rather than swallowing it, and the
    UI says so.

    **The test:** does this storage keep Design data anywhere other than this browser or the
    remote that the design names? If yes, it is the kind that's gone. Storage that never
    outlives one action, and UI state — which panel is open, the grid step, theme — pass it. A
    remembered value is a pointer and never changes how an address reads: `last-branch.ts` and
    `recent.ts` change the links into a design, not what a URL opens. They hold design names in
    plain `localStorage`, outside the encryption, so a sign-out deletes an account's entries.
    `docs/roadmaps/38-one-address-for-a-design.md`

## Stack

- TypeScript, **Next.js 16** (App Router, Turbopack), **PixiJS v8** for the canvas, **React 19**
  for the frame.
- **Auth.js v5, and no database at all.** Sessions are JWT. `session.user.id` is the **Git
  provider's account id**, not a uuid this app minted.
- **Git in the browser is `isomorphic-git` over `@isomorphic-git/lightning-fs`**, a POSIX-shaped
  filesystem over IndexedDB. `isomorphic-git` is lazily imported: it is the largest thing in the
  client bundle. **`client-only` marks the browser side** the way `server-only` marks the other.
  Two of its traps are silent:
  - `statusMatrix` compares mtimes in whole seconds, so two same-length writes in one second look
    unchanged. `readChanges` hashes both sides instead. `docs/roadmaps/32-the-working-tree.md`
  - `setConfig` drops a variable whose name holds a digit, so key anything by branch name in a
    ref, not in config. `docs/roadmaps/33-the-workspace.md`
- **There is no backing service.** `pnpm install && pnpm dev` is the whole of setup.
- **Tailwind v4** (CSS-first, no config file) and shadcn `base-nova` for the frame. `globals.css`
  is the whole palette; `docs/reference/UI.md` §3 says how a token is written.
- **Not over the canvas.** No HTML overlay of per-node controls: a control on a node is drawn in
  Pixi and hit-tested in world space. `docs/reference/UI.md` §2 has the one exception, a
  transient panel at the pointer, and the test it passes.
- Registry YAML (components, rules, scenarios) compiles to a typed module at build time, by
  `scripts/build-registry.ts`.
- **Square-on camera. Pan and zoom, never rotate or tilt** (ADR-002). `Camera` is
  `{ focusX, focusY, zoom }`, and all of it goes through `src/board/projection.ts`.
- **The solve runs in a Web Worker, and the last answer is held.** `solve()` is pure, so the
  worker runs the same function against the same bundled registry — never on a server. The
  headroom ladder is a plan of solves on a pool of workers (ADR-045).

## Layout

**Bounded contexts, one folder each.** `docs/reference/strategic-ddd.md` names them and draws the
context map; this is the shape on disk. There is no `server/` folder: Next _is_ the server, and
`import "server-only"` marks that boundary.

**Two trees: the engine the CLI ships, and the app.** The package holds what must run with no
app. The app depends on the package; nothing goes the other way, and the ESLint fence proves it.

```
packages/kzkt/                                     ← the engine, imported as `kzkt/…`
  registry/      components/ rules/ scenarios/ — *.yaml, compiled at build time
  src/
    simulation/  solver/ rules/ workload output solve-diff critical-path observed traffic-sweep
    design/      the document — commands, diff, integrity, canonical form, history, format
    scenario/    scenario objective submission verdict findings-gate
    registry/    ComponentDefinition, Rule + loader yaml validate generated
    cli/         main check diff explain config — the ONE place allowed to touch a disk
    primitives.ts  the shared kernel — Unit, NodeStatus, NumericValue, SchemaFileBase

src/                                               ← the app
  app/           routes, layouts, server actions   ← global CSS lives here, only here
                 scenes.ts    every route in one place — sceneHref
  components/    ALL React, by feature
  board/         projection camera picking layout *-geometry node-* edge-*
                 interaction/ and store.ts         ← impure: DOM, zustand
  design/        store.ts reconcile.ts design-name ← store.ts impure: zustand
  simulation/    cache.ts                          ← impure: memoises solves
  git-provider/  the port, and what a repository's files say
                 storage/                          ← impure: fetch, next/headers
  workspace/     git in the browser
                 storage/  one module per git noun ← impure: IndexedDB. client-only
  render/        Pixi — draws a resolved BoardViewState and nothing else
  scenario/      storage/  attempt autosave        ← impure: IndexedDB. client-only
  shared/  lib/    the frame's vocabulary
           utils/  liftable anywhere
           infra/  talks to the outside — env, auth, the workspace key
  stories/       Storybook
  proxy.ts       Next 16 middleware
```

- **`GitProviderPort` has one method, `listRepositories`.** Before you add one, ask: _can git
  answer it?_ If yes, it belongs in `workspace/storage/remote.ts`, once, not once per provider.
  `docs/roadmaps/39.5-git-is-real.md`
- **`workspace/storage/` is one module per git noun**: `filesystem`, `working-tree`, `history`,
  `refs`, `remote`, `workspace`. Beside them are the workspace key and its encryption
  (`workspace-key`, `encrypted-backend`, `encryption-migration`), two pointers (`last-branch`,
  `recent`), and `bundle`, `new-design`, `design-without-remote`, `sign-out` and `unauthorized`. **`remote.ts` is
  the only module there that reaches a Git
  remote**, which lets a test stub exactly one thing. The one other request is
  `workspace-key.ts`, to this app's own server. `publishTo` lives in `workspace.ts`, because
  `remote.ts` importing it would make the two import each other.
- `board/` is pure and fenced, but it stays in the app: it is canvas geometry, and a CLI has no
  camera.

**Every context is pure except at four named seams**: `storage/`, `interaction/`, `store.ts` and
`cache.ts`. `shared/infra`, `render/` and the App frame (`components/` and `app/`) are impure
whole. The fence in `eslint.config.ts` marks the impure side by exclusion, so a new file in a
context is fenced by default and **fails closed**.

- The fence forbids **packages as well as folders**. A context may not reach `react`, `pixi.js`,
  `zustand` or `node:*`; `zod` is the one exception, because the schema is Zod.
- **`render/` has a fence of its own.** It takes a fully resolved `BoardViewState`: no store, no
  solve, no registry load.
- Do not "temporarily" disable these. A document that reaches its renderer cannot be mutated
  headlessly or tested without Pixi.
- **When a glob's subject stops existing, delete the rule.** A glob that matches nothing
  enforces nothing, silently.

## Conventions

- **Comments are for what the code cannot say** — a library bug, a constraint invisible from
  here, a workaround, a lint exception. Refactor before reaching for one. **Decisions go in the
  docs**, not beside the code: a decision written twice drifts.
- **`GitProvider`, never a bare `provider`.** GitHub and GitLab are `gitProvider` in code and "Git
  provider" in prose; Auth.js's own notion is `authProviderId`.
- **No `any`.** `strict: true`, plus `noUncheckedIndexedAccess` and
  `exactOptionalPropertyTypes`.
- **Zod is canonical for anything parsed from outside the process** — registry YAML, IndexedDB,
  design files, Server Action inputs. Below `simulation/output.ts` nothing is parsed, so those
  stay plain interfaces. Schema and inferred type share a name; no `Schema` suffix.
- `code-style.md` holds the rest, among them: a client is not a trust boundary, what is not the
  caller's answers 404, and a rule the shape cannot express goes on the schema.
  `docs/reference/GLOSSARY.md` says who the user, a reader and the product owner are.

## Do not

- Do not add a "configure before you can run" step anywhere.
- Do not put node properties in a modal. Sidebar, selection-driven, nodes _and_ edges. Nor behind
  a per-node disclosure: the face is 192×192 and carries its own figures, with no click to
  reveal them. `node-geometry.ts` records why.
- Do not build a discrete-event simulation as the solver. Closed-form propagation plus a fixed
  point. The event simulation in `tests/event-simulation/` is a test instrument: it measures the
  solver's error and never answers for it (ADR-010).
- **Do not remove the only thing that can contradict a visual channel.** The arrowhead is the
  one mark that states an edge's direction apart from the flow animation, and the animation ran
  backwards for 698 commits while the arrowhead was hidden. `docs/roadmaps/45-an-edge-you-can-aim.md`
- Do not let the LLM layer compute or adjust numbers. It explains and grades only.
- Do not hardcode components, rules or scenarios. Everything loads from the registry corpus.
- Do not put the engine or the registry behind a server round trip. Invariant 12.
- Do not build `proxy.ts` from `@/shared/infra/auth`. Use `@/shared/infra/auth.config`. The
  first reaches the network and holds the developer sign-in, which must be absent from a
  production build. The mistake builds clean and fails on deploy.

## Open, deliberately

Don't resolve these silently — flag them. Every question this list has settled is an ADR.

- **Whether a rule's verdict may share an object with the document's own values.** The board's
  answer today is yes, most stable first: `node-badges.ts` puts `finding.title` in slot 0 of the
  row of solver-derived status (ADR-021).
- **Canonicalisation across independent implementations.**
  `packages/kzkt/src/design/canonical-form.ts` settles it for the storage path. What is open is
  agreement between the CLI and the app, which are the two implementations.
- **Whether the original `examples/` corpus exists anywhere.** The seed components were authored
  fresh, and the seeds are stand-ins.
