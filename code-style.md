# Code Style

**Canonical for the code style of this repository, and binding.** It defers to `docs/reference/GLOSSARY.md` for the name of each domain term.

This is the working style contract for `kzkt`. It captures frontend, TypeScript, Next.js, and architecture preferences that are too specific for the formatter alone.

Inherited from an earlier project. The Next.js, Server Action and Tailwind conventions below were written for a stack this repo only adopted in Phase 1.5 — they are binding now rather than aspirational.

Rules are written as defaults for new code. Existing code can be migrated when touched unless the rule protects correctness, security, architecture boundaries, or runtime behavior.

## Principles

### Prefer Explicit Ownership

Code should make ownership obvious: route, screen, module component, shared primitive, store, engine, data, authoring tool, or infrastructure.

When ownership matters, enforce it with import rules instead of relying on review memory.

### Prefer Immutable Flow

Use `const` by default.

Avoid `let`, mutable accumulators, and in-place mutation. Prefer small helpers, arrays, `map`, `filter`, `reduce`, `Object.fromEntries`, and immutable object spreads.

Use mutation only when it is genuinely clearer for imperative control flow, such as algorithmic loops, side effects, early exit, or ordered async work. Call it out in review if the choice is not obvious.

Where mutation is genuinely required, gather it into **one `const`-owned
object** rather than several `let`s. `no-restricted-syntax` bans `let`, and the
long-lived places that need mutable state — a socket's connection, a debounce's
pending write, a memo's cache — all reached the same shape independently:

```ts
const live: { socket: WebSocket | null; retry: Timeout | null } = {
  socket: null,
  retry: null,
};
```

One object says what the mutable surface is, keeps it out of the closure's
namespace, and lets a teardown clear it in one place. Four modules were each
explaining this in a comment before it was written down here.

### Prefer Runtime Validation At Boundaries

All external or persisted data should be parsed before app code consumes it.

Use Zod at boundaries: route `params`, `searchParams`, request bodies, Server Action inputs, API responses, design files read from a repository, share-link payloads, database rows, the generated registry, and `packages/kzkt/registry/*.yaml`.

A client is not a trust boundary. Every Server Action re-parses what it was handed before it writes.

### Prefer Self-Documenting Code

Names carry the meaning. A comment is for what the code cannot say, and nothing else:

- a library bug, or behaviour specific to a version
- a constraint that is not visible from where the reader is standing
- a workaround, and what it works around
- a lint or type exception

Refactor first. If a name, a type, or an extracted function can carry it, that is not a comment.

Do not restate the next line. Do not describe what a function does when its name and signature already say it.

When you touch a file, delete a comment that has low value. Do not make it shorter: a shorter comment that restates the code still restates it. Keep a comment only for a hidden constraint, an invariant that the code cannot show, or the workaround for a defect. A stale decision in a comment is usually a deletion, because its record already holds it.

**Decisions belong in the docs, not beside the code.** Why an alternative was rejected, what a phase changed, what went wrong last time — those go to `docs/adr/`, `docs/roadmaps/`, or `docs/evidence/`.

A decision written in two places drifts, and the copy next to the code is the one that rots, because the docs get revisited when the decision is revisited and the comment does not. Audited 2026-08-14 across `src/design/`, every stale comment found was of exactly this kind: `Edge.fallback` documented as read by nothing while the solver read it in three places; `Provenance` documented as unimplemented while both importers wrote it; four comments citing a content hash deleted by the invariant one of them cited as its authority. Each was long, well argued, and false — which is worse than absent, because length reads as authority.

### Add No Layer Between The Reader And The Thing

Each layer is a thing that the next reader unwraps before they see what happens. The product owner made this binding on 2026-12-11. Do not write these four shapes:

- **A name for a literal that one place uses.** Write the value where it is used. A name that says nothing more than the value is a layer.
- **A function that only wraps a lookup.** Export the map and index it: `TEXT_TONE[tone]`, not `getToneClass(tone)`. CS020 finds a function whose whole body indexes an upper-case map with its one parameter.
- **Library machinery where a plain object works.** `cva` is for a variant component with a base class, defaults and more than one axis, as in `ui/button.tsx` and `ui/badge.tsx`. A map from one key to one class is a `Record<Tone, string>`, as `TEXT_TONE` in `src/shared/lib/colours.ts` is. The record is also stricter: a missing key does not compile.
- **A primitive that stands in for a different thing.** A button that looks like a badge is a `Button` with the classes of a chip, not `Badge render={<button>}`. The component says what the thing is, and the classes say how it looks.

A name is earned by work (`cn()`, `await`, a comparison) or by a second reader. A literal that one place uses earns none, and a bare index into a map can stay inline.

## Naming

### Use Product Vocabulary

Use the product terms consistently:

```txt
component       the definition of a block, from packages/kzkt/registry/components/*.yaml
archetype       one of the seven behaviours the solver simulates
node            an instance of a component on a board
edge            a connection, and where the failure model lives
group           a typed grouping — deployment, trust zone, ownership, logical
design          the document: nodes, edges, groups
scene           a screen you are on — the menu, a scenario, a design
workload        rps and request classes, deliberately not part of the design
request class   read, write, batch, analytics — an open set
solve           the pure function from design to result
finding         something the solver or a rule noticed
derivation      the equation behind a number, emitted per node
scenario        a problem statement with a workload and SLOs
```

`docs/reference/GLOSSARY.md` is the authority for a term. Its rules say how a name holds a unit, a kind and a statistic. Where this list and the glossary differ, the glossary is correct.

`component` means a `ComponentDefinition`, never a React component — say "React component" when that is what is meant, because this file is full of both.

Prefer domain words over generic names such as `item`, `data`, `record`, or `value` when the domain is known.

### Use The Term Of The Field First

`docs/reference/GLOSSARY.md` holds this rule, in "Rules for each context": use the term of queueing theory or of the industry, and give a project term its reason. This document does not repeat it. In a naming question, recommend the standard term first. The product owner made this binding on 2026-12-11.

### Finish The Name

**A name has to be complete on its own.** The reader meeting it in an import list, a
call stack or a jump-to-definition does not have the signature in front of them, and a
name that needs one is a name that has not finished.

Six failures, each with a real instance from this codebase. They are listed because
every one of them shipped, was found in review, and had to be renamed afterwards.

**A dangling preposition with a vague head noun.** `xOf(y)` and `xFor(y)` are fine —
`nodeLayer(node)`, `endpointsFor(connection)` — when the head noun is precise, because the
argument completes the phrase at the call site. They fail when the head noun is not:
`reasonFor(outcome)` never says reason for _what_, and the answer — why the commit
failed — is the whole content of the name. Ask what the missing noun is; if the name
does not contain it, it is not there.

**A name that describes what the function touches rather than what it returns.**
`portFor(target)` returned `{ port, repository }` after an auth check and a database
lookup. It was not a port and it was not a lookup.

**Mechanism words where domain words exist.** CS014 reports `materialise` and `materialize`, `sink`, `hydrate`, `dehydrate` and `marshal`. `materialise` for opening a working copy,
`sink` for the thing that binds a document to its repository. Both named the plumbing
shape rather than the thing, and both survived precisely because plumbing words sound
technical. If the word does not appear in `docs/reference/GLOSSARY.md` and is not
a candidate for it, it is probably a mechanism word.

**A word the architecture is defined against.** `SyncState` named the mirroring design
`docs/evidence/git-native.md` rejects as "the sync-bug factory the substrate avoids". A type
cannot be named for the thing that was deliberately not built.

**A query whose name is the natural name for its result.** `const log = await log(...)`
is what every caller wants to write, and cannot. It is `readLog` now. This one announces
itself the first time the function is used, so write the call site before settling the
name.

**Abbreviations.** `Repo` where the rest of the codebase says `Repository`. The only
acceptable ones are universal — HTTP, API, URL, id and the others listed below.

Two consequences worth stating separately.

**The same word in two bounded contexts is fine and is not a collision.**
`git-provider`'s `Repository` is a remote address; `workspace`'s is a repository on a
disk. Reaching for `Repo` to dodge the overlap makes the naming worse and hides that two
models met. Alias at the one call site that holds both, and record the pair in
`docs/reference/strategic-ddd.md`.

**A qualifier belongs where the name travels, not where it lives.** `Repository` needs no
`Local` inside `workspace/`, where nothing else exists. `LocalRepositoryState` earns it,
because it is read almost entirely in `components/` where the other `Repository` is also
in scope.

### Choose The Clearer Name, Not The Shorter One

A name is long enough when it answers "of what?" and "for what?". The product owner made this binding on 2026-12-11. It goes further than the ban on cut-down words: a full word can still be too short.

```ts
// ✗ Each name gives only the type of the value.
seq;
sequenceNumber;

// ✓ The name says what the number is a position in.
logPosition;
```

`sequenceNumber` is longer than `seq` and says no more, so length is not the test. When two fields share a name and mean different things, each gets its own name. The history's position became `logPosition`, and the counter that tells one refusal from the next became `occurrence`.

Name the value that a function returns, not what its caller does with it. Before you write a new phrase, read the names around it and use their pattern. `fix.ts` has `getPredicateThreshold` and `getDrainPlateauMs`. So the threshold that clears a rule is `getClearingThreshold`, not `getBoundaryToStayUnder`. When a rename leaves two words for one concept in a file, keep one of them.

### Where a preposition goes

**A name that leads with a verb may end in a preposition when the noun of that preposition is the first argument.** The product owner decided this on 2026-12-10. It reverses "a preposition may lead, never trail", settled on 2026-08-25, for a name that leads with a verb. The argument finishes the phrase, so the name does not repeat it:

```ts
listRepositoriesIn(workspace)   findWorkloadsFrontedBy(service, workloads)   readSourcesUnder(root)
```

A noun stays in the name when it says more than the argument. When the noun of the preposition is a later argument, reorder the parameters so that it comes first. Each reorder is a code change of its own.

The rule of 2026-08-25 follows. It still applies to a name that does not lead with a verb, such as a type or a value.

**Leading, a preposition announces a conversion** and reads as an idiom every TypeScript
codebase knows. **Trailing, it promises a noun that never arrives** — so the reader opens
the signature to finish the sentence, which is the thing a name exists to save them.

```ts
toDesignDocument(design)   fromDesignDocument(doc)   // ✓ leads: a conversion pair
capacityFrom(spec)         reasonFor(outcome)        // ✗ trails: promises a noun, names none
```

So a conversion leads with `to` or `from`, and each other function leads with a verb. The next section gives the verbs.

**Universal abbreviations are HTTP, API, URL, id, `Props`, `Ref`, `Config` and `Pct`.** `Props`, `Ref` and `Config`
are React's own vocabulary or near-universal. `Pct` is a percent, from 2026-12-10. Everything else is spelled
out.

**CS014 enforces the mechanical half, and the backlog is cleared.** A bare `of` or `for` is a
**warn**. Banned abbreviations and mechanism words are an **error**, because both are at zero and
the rule is a regression guard rather than a backlog.

From 2026-08-25 to 2026-12-10, CS014 also warned on a trailing `Of`, `For` or `From`. It had 133
findings when it landed, and zero when the product owner removed it. A function name that does
not lead with a verb now fails CS018. What is left is a review question: is the noun of the
preposition the first argument?

The warning left out `In`, `By`, `To` and `At`. They trail phrasal
verbs (`signIn`, `writableBy`), the timestamp convention (`updatedAt`, `resetAt`) and spatial
queries (`depthAt(point)`). `At` was in for one run and produced fifteen findings of pure noise.

**Three more exemptions, each measured rather than assumed.** A DATA field is exempt and a
field holding a FUNCTION is not — `migratedFrom: number` shows its type where it is
declared, while `Figure.of` was a call in a field's clothing and the worst name the rule
found. A VERB-led head makes a sentence rather than a promise, which is why
`createDesignFrom(manifests)` survived and `capacityFrom(spec)` did not. That exemption is now the rule. An earlier version
keyed the first on "-ed" and let `servedFrom` through, which is what keying on grammar
instead of on the thing itself buys you. **A rule that cries wolf is a rule nobody
keeps**, which is why the omissions were measured rather than guessed.

The rest is a review question, and the reason this section exists is that asking it late
costs a rename every time.

### Lead With A Verb

**Each function name starts with a verb, and each verb in the table has one meaning.** The product owner decided this on 2026-12-07, for Phase 61. A verb leaves the plain noun free for the caller's variable:

```ts
// ✗ The function takes the noun, so the caller writes a vaguer name.
const wait = poolWaitMs(threads, workRps, meanHoldMs);

// ✓ The caller keeps the noun.
const poolWaitMeanMs = getPoolWaitMeanMs(threads, serviceRps, holdingTimeMeanMs);
```

| Verb                         | Meaning                                                                                                 | Example                                          |
| ---------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `get`                        | Answers a question about its arguments: a figure, a measure or a part. It changes nothing               | `getNodeLatencyMs(…)`                            |
| `create`                     | A thing that lives on after the call: state that changes, a resource to release, or a record that lasts | `createBranch(…)`, `createDesignStore()`         |
| `build`                      | Makes a new thing from its arguments. The same inputs give an equal value                               | `buildDesignIndex(…)`, `buildDefaultWorkload(…)` |
| `find`                       | Searches among candidates, and can come back empty                                                      | `findIntegrityProblems(…)`                       |
| `parse`                      | Serialised text to a typed value                                                                        | `parseDesignText(…)`                             |
| `format`                     | One value to a string for the screen                                                                    | `formatRps(…)`                                   |
| `render`                     | Draws onto the board, in `render/` only                                                                 | `renderEdges(…)`                                 |
| `read`, `write`              | The app's own storage: IndexedDB, the working tree and `localStorage`                                   | `readAttempt(…)`, `writeDesignFile(…)`           |
| `fetch`                      | The network                                                                                             | `fetchRemote(…)`                                 |
| `download`                   | Saves a file to the user's disk through the browser                                                     | —                                                |
| `to`, `from`                 | A conversion: X becomes Y                                                                               | `toCapacity(spec)`, `fromDesignDocument(doc)`    |
| `is`, `has`, `can`, `should` | A predicate                                                                                             | `hasUnpushedCommits`                             |
| `with`, `without`            | Returns a copy of its first argument with one part changed, and changes nothing                         | `withShards(…)`                                  |
| `use`                        | A React hook                                                                                            | `useHeadroom()`                                  |
| `handle`                     | A local event adapter: it converts the value of a control, wraps a setter, or does two things           | `handleSignOut`                                  |
| `set`                        | Replaces one stored value and does nothing else: a `useState` setter, a store action, a command         | `setReplicas(…)`                                 |
| `add`                        | Puts one thing into a collection or the document, the inverse of `remove`                               | `addNode(…)`                                     |
| `remove`                     | Takes one thing out of a collection or the document                                                     | `removeNode(…)`                                  |
| `clear`                      | Empties a whole thing                                                                                   | `clearAttempt(…)`                                |
| `unset`                      | Takes away a sparse value, the inverse of `set`                                                         | `unsetAutoscale(…)`                              |
| `assert`                     | Throws when a condition fails, and returns nothing                                                      | `assertDesignIntegrity(…)`                       |
| `require`                    | Returns the thing, or throws                                                                            | `requireEdge(…)`                                 |
| `ensure`                     | Makes a condition true, and does the work that it needs                                                 | `ensureOnBranch(…)`                              |

**`create` and `build` differ in what comes back.** Call the function twice with the same inputs. Two equal values mean `build`. Two separate things, such as two stores, two branches or two clients, mean `create`. So `create` makes a thing that lives on after the call: state that changes, a resource to release, or a record that lasts. The product owner decided this on 2026-12-07.

**`get` and `find` differ in what they look through.** `find` searches among candidates and can come back with nothing. A part or a figure that can be absent is `get`, and its type says `| undefined`, as `Map.get` does.

**A name says the positive thing that the caller acts on.** Write `findReportedFindings(…)`, not `findUnsuppressed(…)`. A caller that needs the other set asks for the positive one and tests whether it is empty. The one exception is a domain word that is negative and has no positive twin, such as `unsaved`, `unread` or `unreached`. The product owner decided this on 2026-12-10. No check enforces it.

**A function that returns the commands of a gesture and changes nothing is `plan` + the action**, for example `planArrange(…)`. This replaces `build` + one word + `Command` or `Commands` (the product owner, 2026-12-10). `render` is for `render/` only, and `draw` is a random draw only, as `drawDesignName` is.

**Other verbs name a domain operation, and stay:** `solve`, `snap`, `merge`, `resolve`, `forget`, and the domain verbs that the product owner accepted on 2026-12-10. `scripts/check-code-style.ts` holds that list. A verb that the table gives a meaning has no other meaning. `writeServiceRatio` computes a ratio for writes, and it reads as a write to storage.

**Some domain verbs have one meaning in this project.** Use each one only for that meaning:

| Verb        | Meaning                                                                         | Example                 |
| ----------- | ------------------------------------------------------------------------------- | ----------------------- |
| `request`   | Asks another part to act at its next chance                                     | `requestFraming()`      |
| `release`   | Does what the board does when the pointer lets go                               | —                       |
| `sync`      | Brings a design and its remote branch level: the Sync action                    | `sync()`                |
| `reverse`   | Swaps the two ends of an edge, and nothing else                                 | `reverseEdge(…)`        |
| `cancel`    | Drops scheduled work, such as a frame or a timer                                | `cancelSweep()`         |
| `stop`      | Ends a run and puts back the state from before it                               | `stopSweep()`           |
| `restart`   | Starts a run again from the beginning                                           | `restartSweep()`        |
| `publish`   | Puts a repository on a remote, and nothing else                                 | `publishTo(…)`          |
| `subscribe` | Adds a listener and returns the function that removes it                        | `subscribeToStarred(…)` |
| `grade`     | Gives a pass or a fail against a target                                         | `gradeObjective(…)`     |
| `normalise` | Changes a value to its canonical form                                           | `normaliseHost(…)`      |
| `plan`      | Returns the steps of an action, and changes nothing                             | `planLadder(…)`         |
| `drain`     | Stops taking work, then waits for the work that is already queued               | `drain()`               |
| `pull`      | Takes the newer state of the remote branch into this copy, as `git pull` does   | `pull(headSha)`         |
| `derive`    | Builds the `Derivation` record of a figure, and nothing else                    | —                       |
| `memoise`   | Returns a function that keeps the answer for each input                         | —                       |
| `scale`     | Multiplies every value of its first argument by a factor, and returns a new one | —                       |
| `arrange`   | Puts cards in new places on the board by one rule, as the Arrange panel does    | `arrangeByFlow(…)`      |

**A boundary keeps the verbs of its library.** CS018 lets each one pass only where its library is used:

| Where                                       | Verbs or names that pass                                              | Owner               |
| ------------------------------------------- | --------------------------------------------------------------------- | ------------------- |
| `filesystem.ts`                             | Each POSIX name                                                       | POSIX               |
| `lightning-fs-*.d.ts`, `durable-backend.ts` | Each name of the backend: `saveSuperblock`, `unlink`, `wipe`, `close` | LightningFS         |
| `src/workspace/storage/`                    | `delete`, `clone`                                                     | `isomorphic-git`    |
| `src/render/`                               | `destroy`                                                             | Pixi                |
| `packages/kzkt/src/cli/`                    | `check`                                                               | The `check` command |
| `src/app/`                                  | `generateMetadata`, `generateStaticParams`, `generateViewport`        | Next.js             |
| `cli/terminal.ts`                           | `plain`, `ansi`: values of the type `Paint`, not actions              | The terminal output |

**Two starts are not verbs, and are correct.** A predicate in the third person starts a function that returns a boolean, as `matchesNode` and `needsAttention` do. A standard name from mathematics starts a function that computes it. CS018 takes these: `exp`, `pow`, `log`, `log1p`, `ln`, `sum`, `max`, `quantile`, `median`, `normal`, `erlang`, `exceedance`, `atanh`, `cn`, `fnv`, `midpoint`, `barycentre`, `lerp`, and the `ease` names. No other preposition starts a function name.

**`compute` starts no function name.** The product owner retired it on 2026-12-10, and CS018 says so in its message. Use `get` for a function that answers a question about its arguments, and `build` for one that makes a new thing.

**Three standard algorithms keep their names:** `twoSum`, `fastTwoSum` and `twoProduct`. The literature on exact floating-point arithmetic uses these names, and CS018 lets them pass as whole names in each file (the product owner, 2026-12-10).

**This reverses "pure geometry keeps its bare nouns"**, settled on 2026-08-25. That rule found the collision with the caller's variable only theoretical outside I/O. The solver showed that it is real: `const wait = poolWaitMs(…)`.

**When it applies.** CS018 compares the first word of each function name with the words above, in each file. The names that broke the rule on the day that it landed are on its legacy list. The list only gets shorter: a rename takes a name off it, and no change adds one. A noun use of a verb passes CS018. The glossary table of its context names it, so that CS016 finds it.

### Match Case To Layer

Use PascalCase for components and exported named types.

Use camelCase for internal TypeScript values, functions, props, and object fields created by frontend code.

Use kebab case for files and route segments.

Use snake_case only when mirroring persisted schema, JSON, database, module keys, or external API fields.

Translate snake_case into semantic camelCase at the boundary when code needs to work with the value locally.

### Name Booleans As Predicates

Boolean variables, boolean-returning functions, and boolean props should be predicate-shaped unless they directly mirror schema/API/persisted data.

Good names:

```ts
const isFromOutside = source !== "default" && source !== "stated";
const isEmptyRead = current !== null && current.result === null;
const isSignInConnection = connection.source === "sign-in";
```

Schema fields can keep their source name:

```ts
response.expires_in;
response.refresh_token;
```

Derived values should use frontend predicate names.

### Say Where A Number Starts Counting

Ordinal numbers use the suffix to declare their base, so two of them sitting next to each other cannot be silently swapped.

- **`…Index` is 0-based.** It indexes an array, the way JavaScript does.
- **`…Position` is 1-based.** It counts occurrences, the way a person does.

```ts
// 0-based: the third node is at 2
const nodeIndex = design.nodes.findIndex((node) => node.id === nodeId);

// 1-based: the third entry logged is 3
const logPosition = base.length + 1;
```

`HistoryEntry.logPosition` is the reason this is written down. It sat beside a 0-based `cursor` covering the same entries, `cursor === logPosition - 1`, and nothing in either name said so — mixing them lands one command off, which shows up as a design that looks almost right rather than as an error.

Prefer keeping a number in the base its source hands you rather than converting for tidiness. `logPosition` is 1-based because Phase 17 first took it from a Redis `INCR`, which returns 1 on its first call. Redis went at Phase 36, and the base stayed.

### Name Interchangeable Parameters

Four parameters of one primitive type take an object. Below four, the order is something a reader holds; at four it is something only the signature knows, and every transposition of them compiles.

```ts
// The compiler accepts any of the 24 orderings, and 23 of them are wrong.
writeRememberedBranch(workspaceId, repositoryId, designPath, branch);

// One of them, now.
writeRememberedBranch({ workspaceId, repositoryId, designPath }, branch);
```

**Same type, not "primitive".** A `string` beside a `number` cannot be swapped silently, so the count is per type. `getEdgeBaseRps(edge, segmentId, rate, component, resolved, isWrite)` is a long list rather than an ambiguous one, and the compiler is already doing the checking.

**Anywhere in the list, not adjacent.** A caller writes the whole list at once, and nothing about a parameter in the middle protects the two either side of it.

**The subject stays positional.** The fix is an object for the interchangeable half, not for everything — `getEdgeWaitMs(edge, segmentId, { … })` still reads like the four siblings that take `(edge, segmentId, …)`.

**Four is a measurement, not a preference.** Across 941 functions in this repo, three flags 55 — `clamp(value, min, max)`, `lerp(from, to, t)`, thirteen `edge(id, from, to)` test helpers — where the order IS the convention. Four flags nine, of which eight are functions nobody can call from memory.

Two shapes were tried and rejected, and the reasoning is the useful part. **Length alone** flags `renderEdges`, whose eleven parameters are eleven distinct object types, so every transposition is already a type error. **The call-site reading** — three or more adjacent bare literals — finds 322 sites here and is almost entirely `cn(…)`, `join(…)` and `resolve(…)`, where positional strings are the point.

Enforcement: Test/script-enforced, `CS015`.

### Split A Function That A Boolean Switches

**A boolean parameter that chooses between two formulas makes two functions.** The product owner decided this on 2026-12-07, for Phase 61.

```ts
// Two latencies behind one flag: one for a full node, one for a node that is not full.
getNodeLatencyMs(serviceMs, stretchFactor, drainMs, isFull, poolWait);
```

Each caller knows which latency it wants, so it calls that function by its name. A boolean that is data, as `isMeasured` is on a record, or that a function only passes on, is not a flag.

Enforcement: CS019, in each file. The 26 functions that broke the rule on the day that it landed were put on its legacy list.

### Name Complex Conditions

Name complex booleans before JSX or branching.

```tsx
const isMistyped = typed !== "" && !isArmed;
```

Avoid placing multi-clause conditions directly in JSX.

PR004 checks each JSX expression, `if`, `while` and ternary in each file, at three terms or more. A ternary inside a `return` counts too, because its condition is not the returned value. A returned boolean stays out, because the name of its function names the condition. The 69 conditions that broke the rule on the day that it widened were put on its legacy list.

## TypeScript

### Use `interface` And `type` Deliberately

Use `interface` for component props, context values, and named object shapes intended to be extended or read as entities.

Use `type` for unions, discriminated unions, mapped types, function aliases, and derived schema types.

```ts
interface FigureSourceMenuProps {
  figure: string;
  offered: readonly ChosenSource[];
  onChoose: (source: ChosenSource) => void;
}

type ChosenSource = "default" | "stated" | "measured";
```

### Derive Runtime Unions From Constants

When a value exists both at runtime and type level, define the runtime value first and derive the type. When code also parses the union, it is a Zod enum, and the type has its name:

```ts
export const Archetype = z.enum([
  "client",
  "proxy",
  "service",
  "datastore",
  "cache",
  "queue",
  "stream",
]);
export type Archetype = z.infer<typeof Archetype>;
```

Use `as const` for literal discriminants and readonly registries when it improves inference.

### Avoid Broad Assertions

Avoid broad `as` assertions and non-null assertions in product code.

Prefer Zod parsing, type guards, discriminated unions, early returns, or helper functions that narrow.

Use `unknown` over `any` at boundaries, then parse or narrow immediately.

### Type Exported Boundaries

Exported non-component helpers, route helpers, and boundary functions should declare return types.

Local component helpers can rely on inference when the return type is obvious.

Use `ComponentProps<typeof Primitive>` or `ComponentProps<"button">` for primitive wrappers, not broad custom prop duplication.

### Keep Files And Functions Within Budgets

Use file and function size as a pressure signal — and note that only one of the two is a gate.

Product files should stay below the project line budget, and `CS011` fails the build when one does not. Top-level function length is reported by `CS012` at `info` and blocks nothing.

`CS013` holds a comment to the paths it cites. A backticked token that names a
file in this repo — `docs/roadmaps/09-account-required.md`, `design/store.ts`, a bare
`proxy.ts` — has to resolve, because a reader who greps a dead one finds
nothing and cannot tell whether the note is stale or they are.

It judges only what is unambiguously ours. A first segment this repo owns, or a
bare filename with a source extension; everything else — `zustand/vanilla`,
`/designs`, `@/render`, `q^(1/N)`, `dark:hover:bg-muted/50` — is left alone.
The known miss is a wrong directory in front of a right filename: `engine/format.ts`
passes on the strength of `shared/lib/format.ts`. A rule that misses is
recoverable; one that cries wolf gets switched off.

That asymmetry is deliberate (2026-08-14). "Split Files By Responsibility" below already says extract by responsibility, testability and scanability rather than by line count — and a rule that fails at a fixed function length says the opposite. When the two disagreed, the number won, because it was the one with teeth: helpers appeared whose only justification was getting a parent under the ceiling, and every such shave leaves the parent harder to name. Length is still evidence that a function is doing several things, so it is still reported; it is not evidence enough to refuse a commit.

When a file crosses its budget, extract a typed helper, local subcomponent, hook, schema owner, or feature-local module. Do not silence the budget by moving unrelated code into a generic dumping ground — that trades a long file for a badly named one.

## Components

### Declare Components As Named Functions

Use function declarations for React components.

```tsx
export function FigureSourceMenu({
  figure,
  source,
  offered,
  defaultText,
  onChoose,
}: FigureSourceMenuProps) {
  // ...
}
```

Do not use arrow-function components in product code.

Do not use `React.FC` or `FunctionComponent`.

Import React APIs and types by name. Do not use the `React.` namespace.

```tsx
import { useContext, useMemo, type ComponentProps, type ReactNode } from "react";
```

Use `useContext(...)`, `useMemo(...)`, `ReactNode`, and `ComponentProps`, not `React.useContext(...)`, `React.useMemo(...)`, `React.ReactNode`, or `React.ComponentProps`.

### Use Named Props Interfaces

Exported components use `interface ComponentNameProps`.

Use named props interfaces for any component with more than one prop or any reusable prop shape.

Inline prop types are acceptable only for tiny local components and framework boundary components where the shape is not reused.

### Keep Local Subcomponents Named

Local subcomponents should be named functions.

Keep them local while they are small, stateless, parent-only, and easy to scan.

Extract to a new file when they own state, effects, branching, reusable behavior, or make the parent hard to read.

### Order Component Files Consistently

Inside a component file, prefer this order:

1. Props and local types
2. Constants and local helpers
3. Component function
4. Hook reads
5. State and refs
6. Derived values
7. Handlers
8. Render helpers
9. Return JSX
10. Local subcomponents

Exported component files should declare props before the first exported component. Local subcomponents should live below the primary exported component unless the file is a shared UI primitive with its own established primitive-export pattern.

## Props And Component APIs

### Name Callback Props By Intent

Callback props use `onX` names from the child component's perspective.

```tsx
onSelect;
onChange;
onClear;
onChoose;
onCommit;
```

Use named payload types when the callback object has domain meaning.

```ts
onChoose: (source: ChosenSource) => void;
onCommit: (next: WorkloadInput) => void;
```

### Prefer Slots For Extension Points

Use `children` for the main body.

Use named `ReactNode` slots for secondary regions:

```tsx
icon: ReactNode;
panel: ReactNode;
```

Do not add boolean props that imply hidden layout branches when a slot or variant would make the API clearer.

### Follow Controlled Component Conventions

Generic controlled primitives use standard pairs:

```tsx
value / onValueChange;
open / onOpenChange;
checked / onCheckedChange;
```

Domain components use domain pairs:

```tsx
source / onChoose;
workload / onCommit;
```

### Keep Shared Components Presentational

Shared UI and layout primitives receive props and callbacks.

They should not import stores, routes, the renderer, or persistence.

### Pass The Right Amount Of Data

Pass a whole domain object only when the child renders or reasons about that domain entity.

Pass specific fields when the child only needs specific fields.

## State, Hooks, And Events

### Store Source-Of-Truth State Only

Store state that cannot be derived.

Derive counts, booleans, labels, selected objects, grouped collections, and display state from existing state when practical.

Separate state for independent fields. Group state only when the fields must update together to avoid impossible states.

### Match State To Its Scope

Use local `useState` for component-private UI state.

Use Zustand for persisted or cross-route product state.

Use Context for scoped orchestration APIs and provider-owned behavior.

Use Server Actions or server data for server-owned mutations and data.

### Select Store State Narrowly

Use narrow Zustand selectors.

Do not read the whole store in render code.

`store.getState()` is acceptable in effects, events, persistence helpers, initialization, and one-shot snapshots, as `keyboard-controls.ts` reads the design store. Avoid it during render.

### Use Hooks For One Concern

Shared hooks used across routes or features live in `src/hooks/use-*.ts`.

Feature-only hooks stay feature-local.

Context accessor hooks live beside their provider.

File-private hooks are fine when they are small and used by one component only.

Hooks should own one concern. Split hooks that manage unrelated concerns.

Hooks that perform effects must make the external system obvious from the name:

```tsx
useSolveWorker(enabled);
usePersistentStorage();
```

### Return Named Values From Hooks

Hooks returning multiple named values or actions should return an object.

```tsx
return { text, setText };
```

Tuples are reserved for React-like primitives where ordering is obvious and local.

Exported hooks should avoid tuple APIs unless they intentionally mirror React's API shape.

### Expose Domain Actions

Context and hook APIs expose domain actions, not JSX handler names.

Good:

```ts
dispatch;
undo;
redo;
setWorkload;
```

Avoid leaking names like `handleUndo` from hooks or context. Migrate those names when touched.

### Use `handleX` For Local Event Adapters

Use `handleX` for local JSX event handlers inside the component that wires them to DOM or component events.

```tsx
const handleSignOut = () => {
  startSignOut(async () => {
    await signOutOfAccount();
  });
};
```

Async actions should read as commands:

```ts
signOutOfAccount;
disconnectGitProvider;
fetchPublishTargets;
```

Avoid generic names such as `handleAsync`.

Do not pass `handleX` across component boundaries unless the receiving prop is explicitly an event adapter.

### Keep Inline Callbacks Tiny

Inline callbacks are fine for tiny adapters.

```tsx
onClick={() => void repository.switchTo(each)}
```

Extract inline callbacks when they contain branching, async work, multiple statements, or domain meaning worth naming.

If a handler needs an event object, name it `event`. Use `e` only for tiny inline stop-propagation adapters.

### Guard Before Acting

Event handlers should guard duplicate or impossible states at the top, then perform the action.

### Use Memoization When Identity Or Work Matters

Use `useMemo` for meaningful derived work, stable object/array identity passed to memoized children, sorting/filtering/shuffling, expensive transforms, or random initialization that must not rerun.

Do not wrap a plain property access in `useMemo`.

Use `useCallback` when callback identity matters: memoized children, context values, hook dependencies, or components that depend on callback identity.

Do not use `useCallback` for every native event handler by default.

### Keep Effects For External Sync

Effects synchronize with external systems: browser APIs, timers, storage, subscriptions, logs, network sync, and imperative animation.

Do not use effects to derive render values from props or state.

Exhaustive-deps disables must include a specific reason.

## Rendering

### Use Early Returns For Whole States

Use early returns for whole-component states: loading, empty, missing data, unauthorized, or fatal error.

```tsx
if (read === undefined) return <BoardSkeleton label={name} />;
```

Avoid non-null assertions caused by wrapper components.

### Keep Inline JSX Conditionals Small

Inline `&&` is fine for small fragments.

Use prepared variables, helper functions, or subcomponents for large branches.

Avoid nested ternaries in JSX and in `cn()`.

### Prepare Branching Props Above The Return

If a prop is chosen by state, compute it before JSX.

```tsx
const label = open ? "Hide the inspector" : "Show the inspector";
```

### Name A Value Before A Prop Uses It

Give a value its name on a line of its own, then pass the name. A JSX prop holds a name, a literal or an event handler. It does not call a function or calculate a value. The product owner made this binding on 2026-12-11.

```tsx
// ✗ The reader works out the value inside the markup.
<a href={buildRepositoryUrl(repository)}>

// ✓ The value has a name before the markup uses it.
const triggerName = `Source of ${figure}: ${word}`;
// …
aria-label={triggerName}
```

`cn(…)` in `className` is the exception, because the class list is the value. Destructure the keys that you need, and do not pass the container on.

Enforcement: PR006 finds a call, or an awaited call, in a JSX prop. The 70 props that broke the rule on the day that it landed were put on its legacy list.

### Extract Complex List Items

If a `.map()` body has multiple derived values, branching, handlers, or nested layout, extract a named local component or helper.

### Use Typed Registries For Static Rendering

Use typed object registries for static slug, mode, status, or type rendering.

```tsx
export const CATEGORY_COLOUR = {
  external: "canvas-category-external",
  networking: "canvas-category-networking",
  compute: "canvas-category-compute",
  storage: "canvas-category-storage",
  messaging: "canvas-category-messaging",
} as const satisfies Record<ComponentDefinition["category"], string>;
```

Use `Map` only for dynamic grouping, accumulation, non-string keys, insertion-order behavior, or Map-specific operations.

## Data, Schemas, And Results

### Put Schemas At Boundaries

Zod schemas live where data enters the app:

```txt
static JSON imports
route params
route searchParams
Server Action inputs
API responses
FormData
design files read from a repository
share-link payloads
database rows
the generated registry
```

UI consumes parsed and normalized data, not raw boundary shapes.

### Export Types From Schema Owners

Export parsed types from the schema owner with `z.infer` or `z.output`.

**The schema and its type share a name.** One concept, one word — `Param` is `Param`
wherever you meet it, and TypeScript's separate value and type namespaces are what make that
legal rather than clever. `import { Param }` fetches the validator, `import type { Param }`
fetches the type, and the import form already says which.

```ts
export const Param = z.discriminatedUnion("kind", [...]);
export type Param = z.infer<typeof Param>;
```

**No `Schema` suffix**, which `CLAUDE.md` states as a rule and every exported schema follows. This example
showed `GenerationRecordSchema` until 2026-08-25 and was the only thing in the repo
contradicting it — a canonical example that broke the rule it sat next to, which is worse
than no example.

Use `z.input` only when code intentionally accepts the raw pre-parse shape.

### Read The Environment Through `env`

The environment has one shape, and the product owner made it binding on 2026-12-11.

- **One module.** `src/shared/infra/env.ts` parses the environment with Zod at import and exports one const, `env`. A bad environment stops the boot, not the first request that reads it.
- **No split for server and client.** There is no `server-env.ts` and no `server-only` marker. On the client, each variable except `NODE_ENV` reads as `undefined`.
- **No accessor and no derived boolean.** Callers destructure the variable that they need: `const { NODE_ENV } = env;`. Do not export `isAuthConfigured` or a `getEnv()`: each site checks the one variable that it needs.
- **Absent means `undefined`.** `null` means that a lookup ran and found nothing.

In `src/`, no file but `env.ts` reads `process.env`. The CLI reads its own environment in `packages/kzkt/src/cli/`. BD004 finds a read anywhere else in `src/`.

### Normalize Data Before Render

Use Zod defaults, transforms, and discriminated unions so render code does not need `!`, nullable branches, or type guesses.

Optional fields should mean the absence is meaningful, not just unnormalized.

Prefer Zod discriminated unions over broad objects with many optional fields when the type controls which fields exist.

### Make Parse Failures Useful

Use `safeParse` for request or user-controlled data so callers get a useful failure.

Use `parse` for trusted static/build-time data where failure should be loud.

Parse failures that can reach a user, log, or API response need route-specific or action-specific context, not only raw Zod output.

### Put A Rule The Shape Cannot Express On The Schema

When a rule cannot be written as the shape of a type, write it as a check on the schema, not only in a test. Then a bad file fails when it loads, where its author sees the reason, and not only in CI.

The pattern is the `superRefine` on `ComponentDefinition` in `packages/kzkt/src/registry/component.ts`: it refuses a param whose range leaves the domain that the solver accepts.

### Keep Schema Ownership Feature-Local

Each context owns its types, and there is no barrel — `CLAUDE.md` names the
contexts and `docs/reference/strategic-ddd.md` draws the map. A schema lives with the
thing it describes:

```txt
packages/kzkt/src/design/design.ts        the document
packages/kzkt/src/registry/component.ts   a component definition
packages/kzkt/src/registry/rule.ts        a rule
packages/kzkt/src/simulation/workload.ts  the load a design is asked to carry
packages/kzkt/src/scenario/scenario.ts    a scenario and its SLOs
```

Avoid re-export-only `types` files unless they reduce coupling. Re-exports that hide the true owner make import-boundary rules harder.

### Separate Data From Logic

Pure logic that evaluates data belongs in the context that owns it — see `docs/reference/strategic-ddd.md`.

If both a context and the UI need display metadata, put it in `src/shared/lib/*` — that is what `colours.ts` is, after five components turned out to be importing it from inside the renderer.

Validation helpers should be neutral, generic, side-effect-free, and not import feature data.

### Use One Result Pattern

New helper-level results use the project result pattern:

```ts
type Result<T> = { success: true; data: T } | { success: false; error: AppError };
```

`succeed(data)` and `fail(code, facts)` in `src/shared/utils/result.ts` make the two halves. The code is one of the catalogue in `src/shared/errors/catalogue.ts`, which has the words for the person and the step that helps (ADR-056).

Avoid adding new `ok` / `error` variants. Existing variants can be migrated when touched.

This is about the **shape**, not the helper names. `{ ok: true }` as an alternative discriminant is the thing being ruled out; a constructor called `ok()` that returns `{ success: true, data }` is the right convention with a shorter name for it. `CS004` reads it that way — it flags the shape unconditionally, and the name only in a file that never mentions the canonical one.

## Async, Forms, And Feedback

### Prefer React Pending Primitives

Use React pending primitives when pending state belongs to a transition or Server Action:

```tsx
useTransition();
useActionState();
```

Explicit loading state is fine for streams, subscriptions, long imperative workflows, or non-React async work.

Avoid duplicating pending state when React Hook Form, `useTransition`, or `useActionState` already exposes the same state.

### Parse Fetch Responses

Client fetch code parses response payloads with Zod before consuming them.

Error-body parsing must be defensive because error responses may be malformed or empty.

Guard `response.body` before reading streams.

### Use React Hook Form For Real Forms

Use React Hook Form for real forms: multi-field input, validation, submission, server errors, and async actions.

Simple local controls can stay as local state: search filters, toggles, segmented controls, and one-off UI inputs that are not submitted as a form.

A `<form action={serverAction}>` around one field or none is a local control, not a real form, and stays exempt — it needs no client state and works with JavaScript disabled. `RC004` enforces the "multi-field" line literally, at two fields. A single field with genuine validation is a review call, and the rule deliberately stays quiet about it rather than guessing.

`react-hook-form` and `@hookform/resolvers` should be added before building new complex forms in this repo.

Use Zod with `zodResolver`.

React Hook Form owns field values, validation errors, dirty state, and submission state.

Do not mirror form fields in `useState` unless the state belongs to adjacent UI behavior rather than submitted data.

Use `register` for native inputs. Use `Controller` or `useController` only for controlled custom inputs that cannot be registered directly.

Use `form.setError("root.server", { message })` for server/action failures.

### Name Submit Actions By Intent

Give the submitted action a domain name, as `signInWithGitHub` and `disconnectGitProvider` have. With React Hook Form, call its `handleSubmit` at the JSX boundary.

### Use Toasts For Transient Events

Use toasts for transient events: save success, copy success, and background action failures where the user can keep working.

Do not use toasts for blocking form validation, page load failures, or workflow errors that need to stay visible.

The toast is the Base UI Toast primitive, not a separate package. Every other file in `src/components/ui/` builds on `@base-ui/react`, and that library has its own toast queue, so a package would add a dependency for something already in use.

### Use Inline Feedback For Contextual Failures

Use inline alerts or errors for blocking and contextual failures: failed generation, failed submit, invalid state, missing setup, or unavailable data.

Each caught error becomes an `AppError` through `readCaughtError` (ADR-056). It holds the words, the step that helps, and what was really said. A window shows it with `FailureMessage` above its buttons, and a toast with `showFailure`. The title says what could not be done.

```tsx
showFailure({ title: "Could not sync", error: readCaughtError(error), repository });
```

### Make Empty And Loading States Actionable

Empty states should say what is empty and, when useful, what the next action is.

```tsx
No rounds yet - pick a module to start.
```

Loading and disabled labels should describe the current action:

```txt
Generating...
Redirecting...
Publishing...
```

Avoid generic `Loading...` when the action is known.

### Give Each Part Of A Value Its Own Field

`docs/reference/UI.md` §2 holds this rule: a user never types a separator that a format needs. Keep the parts apart in the code too. A function returns `{ subject, body }`, and one function joins them where a string is needed.

## Next.js App Router

### Keep Routes Server-First

Routes and layouts are Server Components by default.

Server Components fetch, parse, and normalize data.

Client Components receive serializable props and own interactivity.

### Add `"use client"` Only For Client Behavior

Add `"use client"` only when the file uses client behavior:

```txt
state or effects
browser APIs
event handlers
router hooks
context providers
Zustand hooks
Motion runtime behavior
client-only UI primitives
```

Avoid turning a whole route client-side because one child is interactive. Extract the interactive child.

### Pass Serializable Props Across The Boundary

Props crossing Server Component to Client Component boundaries must be serializable.

Do not pass functions from Server Components to Client Components.

Use Server Actions for mutations or define handlers inside the Client Component.

Props crossing this boundary should be normalized app types, not raw request or search data.

### Keep Providers Deep

Providers should wrap the smallest subtree that needs them.

Prefer thin client boundary files: hydrate state, compose providers, render an interactive child.

Use `dynamic(..., { ssr: false })` only for components that truly depend on client-only state or hydration behavior.

### Parse Route Inputs On The Server

Route `params` and `searchParams` are promises in current App Router patterns. Await them and parse them with Zod before use.

Client Components should receive typed, normalized values.

Avoid `useSearchParams()` in a Client Component when the server page can parse and pass the value.

### Use Suspense And Error Boundaries Deliberately

Use `loading.tsx` for route-level fallbacks.

Use local `Suspense` for subsection fallback inside an otherwise renderable route.

`error.tsx` is a Client Component and should offer a retry path when possible.

### Keep `proxy.ts` For Next 16 Middleware

In Next 16, `proxy.ts` is the middleware filename. Do not delete it as dead code just because there is no `middleware.ts`.

## Server Actions And Route Handlers

### Default UI Mutations To Server Actions

Use Server Actions for app-internal mutations started by React UI:

```txt
form submits
button or event mutations
create/update/delete actions with no external client
actions that redirect or revalidate app data
actions that integrate with useActionState or useTransition
```

Server Actions are not public API contracts. Do not use them when another client needs a stable URL.

Server Actions live near the feature that owns them:

```txt
src/app/actions.ts         -> sign in, sign out, disconnect a Git provider
src/app/designs/actions.ts -> list the places a design can be published
```

### Use Route Handlers For HTTP Endpoints

Use Route Handlers for real HTTP endpoints:

```txt
GET data endpoints
SWR/fetch read APIs
webhooks
external clients
streaming responses
file downloads or uploads
custom headers
auth callbacks
local tooling endpoints
```

The Route Handlers in this app:

```txt
/api/auth/[...nextauth]          -> Auth.js owns the protocol
/api/git/[...path]               -> git's smart HTTP, proxied for the browser's clone
/connect/[gitProvider]           -> the start of the connect flow, which is not Auth.js's
/connect/[gitProvider]/callback  -> the OAuth callback that the Git provider calls
/connect/[gitProvider]/installed -> where a GitHub App installation returns
/api/workspace-key               -> the key of the signed-in account's local designs
```

Each one but the last is an HTTP endpoint that a third party or git itself calls, so none of them is a choice.
`/api/workspace-key` is the exception: this app's own client calls it. It returns the key of "My
local designs" for the session, and `SECURITY.md` says how it is guarded.

A design goes through neither. The browser writes it to its working copy (`src/workspace/storage/working-tree.ts`), and a push goes through the git proxy. The Server Actions change the session and the connections of a Git provider. `NX004` reports each client-side `POST`, `PUT`, `PATCH` or `DELETE` fetch in a `"use client"` file. It has no exemption: a client mutation goes through a Server Action.

### Keep Route Handlers Thin

Route Handlers parse the request, call a helper, and return a response.

Put file/domain work in route-local helpers, or the owning context when reused.

Local-only filesystem APIs must call a shared guard before any file access.

Validate ids before using them in file paths. Allowlist characters; never trust path segments directly.

### Answer 404 For What Is Not The Caller's

A request for something the caller may not have answers 404, never 403. A 403 says that the thing exists, and that is already more than the caller may know.

`src/app/api/workspace-key/route.ts` answers 404 to a session with no account id, behind the proxy's 401 for a request with no session. A design address that the caller's Git provider does not reach calls `notFound()` (`src/app/designs/[...address]/page.tsx`).

## Styling And Layout

### Use `cn()` For Dynamic Classes

Use `cn()` when class composition has variants, conditions, base plus caller `className`, or repeated class logic.

Plain `className` strings are fine when fully static.

Order class sources as base classes, variant/state classes, then caller `className` last.

Prefer variant maps for repeated visual states.

Avoid nested ternaries in `cn()`; derive semantic state first.

### Prefer Constrained Full-Width Layout

Prefer constrained full-width containers over arbitrary fixed widths.

```tsx
className = "w-full max-w-2xl";
```

Use composition of layout primitives such as `flex`, `grid`, `gap`, `min-w-0`, and `max-w-*` before adding custom CSS.

### Prevent Text Overflow

Use `min-w-0` on flex and grid children that contain truncating or wrapping text.

Use `truncate` only when losing text is acceptable. Otherwise allow wrapping with stable layout.

Avoid viewport-scaled font sizes. Use explicit text scale classes.

### Use Modern Viewport Units

Use `100dvh` for viewport-height app shells, not `100vh`.

Account for safe areas on fixed bottom or top UI.

```tsx
className = "bottom-[calc(3.5rem+env(safe-area-inset-bottom)+0.75rem)]";
```

### Keep Interactive Surfaces Stable

Stable interactive surfaces should have stable dimensions: icon buttons, fixed bottom actions, cards, option rows, and nav bars.

Avoid layout shifts from dynamic text by reserving height when needed.

## Accessibility

### Prefer Native Semantics

Use native semantic elements first:

```txt
button
Link / a
form
label
input
nav
main
section
```

Use `button` for actions and `Link` or `a` for navigation.

Do not use clickable `div`s.

If a custom interaction cannot use a native element, it must declare a role, be keyboard reachable, and handle the keyboard behavior for that role.

### Name And Label Controls

Icon-only controls need an accessible name through `aria-label` or `sr-only` text.

Images need explicit `alt` text. Decorative images use `alt=""`.

Labels must be explicitly associated with controls.

Prefer `useId()` over deriving ids from display text.

### Expose Custom Interaction Semantics

Custom choice groups must expose their semantics:

```tsx
role="radiogroup";
role="radio";
aria-checked={isSelected};
aria-label={title};
```

Keyboard behavior should match the component role. If we build custom interactions, we own keyboard behavior too.

### Announce Dynamic Changes

Use `aria-live="polite"` for dynamic status updates.

Use `role="alert"` for user-facing errors that need immediate announcement.

Dialogs and drawers need an accessible title. Use a visible title when possible and `sr-only` title when the title is redundant visually.

If a dialog intentionally has no description, set `aria-describedby={undefined}` deliberately.

### Preserve Focus And Disabled Semantics

Preserve visible focus rings on every interactive element.

Do not remove outlines unless an equivalent `focus-visible` style replaces them.

Disabled controls must use real `disabled` or `aria-disabled` semantics.

Disabled state should not be the only way the user learns why an action is unavailable. Render nearby explanatory text when the reason matters.

## Constants, Collections, And Registries

### Name Product Rules And Units

Name domain rules, thresholds, timers, delays, cache durations, retry counts, and external limits as constants.

Unit-bearing constants must include the unit. Each other number, constants included, ends in its kind: `docs/reference/GLOSSARY.md`, "A number states its unit, its term or its kind".

```txt
AUTO_DISMISS_MS
TAGLINE_INTERVAL_MS
REVEAL_DURATION_SECONDS
MAX_UPLOAD_BYTES
MAX_RESULT_COUNT
OPACITY_PERCENT
```

A duration in seconds says `_SECONDS`, as `CONNECT_STATE_MAX_AGE_SECONDS` does.

Timer and CSS animation constants use milliseconds and should say `_MS`.

### Use Upper Snake Case For Registries

Domain constants, static registries, and config maps use `UPPER_SNAKE_CASE`.

```ts
CATEGORY_COLOUR;
STATUS_COLOUR;
ZOOM_RANGE;
CARD_SIZE;
```

Prefer `satisfies Record<KeyUnion, Value>` for static config maps.

Avoid `Record<string, Value>` when the keys are known.

### Keep Constants Near Their Owner

If a constant controls product behavior, put it near the behavior owner.

Move it to shared config only once reused across owners.

One-off visual Tailwind values can stay inline when they are layout composition.

### Use Stable Keys

React list keys should use stable domain identifiers:

```tsx
key={node.id}
key={trafficSegment.id}
key={design.designPath}
key={point.nodeId}
```

Index keys are allowed only for static, display-only lists that never reorder, insert, delete, or hold per-row state.

If list text can duplicate, do not use text alone as a key.

### Make Reset Keys Obvious

`key` can intentionally reset component state, but the variable should make that intent obvious. In `inspector.tsx`, a new selection gives the panel a new key, so the panel drops the state of the last node:

```tsx
<NodePanel key={node.id} node={node} component={component} state={solution.nodes[node.id]} />
```

### Choose Lookup Structures By Use

Use `Set` for repeated membership checks.

Use arrays with `includes` only when the list is small or checked once.

Use `Map` for dynamic grouping, accumulation, non-string keys, or insertion-order behavior.

Use typed objects for static registries.

Build lookup maps once when doing repeated `find` lookups across renders or loops.

### Treat Slugs And IDs As Data

Slugs and ids should be treated as data, not recomputed ad hoc in render.

Extract a helper when converting labels to slugs.

Route slugs and ids from `params` must be parsed with Zod before use.

Avoid interpolating raw ids into `querySelector`. Prefer refs keyed by id. If selector lookup is necessary, escape the id first.

`data-*` ids are fine for tests, animation, and DOM lookup, but they should mirror stable data ids.

## Imports, Files, And Boundaries

### Keep Import Groups Predictable

Use this import order. `simple-import-sort` in `eslint.config.ts` sorts the groups, so a fix puts them back:

1. The `"use client"` directive, when the file has one
2. Side-effect imports, alone, such as `import "server-only"`
3. React and Next.js
4. Third-party packages
5. Internal `@/` imports
6. Relative sibling imports
7. Imports of types only

Mark a type with `type`. An import that holds only types is `import type { … }`. An import that also holds a value marks each type inline: `import { type DesignStore, createDesignStore }`.

Use `@/` for imports across directories. Use relative imports for sibling files inside the same feature folder.

### Split Files By Responsibility

Extract by responsibility, testability, and scanability, not line count alone.

Keep pure helpers before components in the same file until they become shared or independently testable.

Keep config close until it is shared, large, or testable.

Prefer feature-local siblings before global folders.

Use:

```txt
src/<context>/*        -> a bounded context: its model, and nothing else's
src/<context>/storage/ -> that context's persistence  (impure seam)
src/<context>/store.ts -> that context's client state (impure seam)
src/shared/lib/*       -> this app's shared vocabulary
src/shared/utils/*     -> liftable into any project unchanged
src/shared/infra/*     -> env, auth, sign-in             (impure)
src/components/*       -> ALL React, by feature
src/components/ui/*    -> generic primitives
```

Contexts are named in `docs/reference/strategic-ddd.md`. A file belongs to a context when the
context owns the decision it encodes, not when it happens to be imported from there.

### Enforce Import Boundaries

ESLint enforces the boundaries, not review memory: `no-restricted-imports` for layers and packages, and `import/no-restricted-paths` for the seams inside a context.

Expected ownership direction:

```txt
app/        -> components/ -> a context (src/<context>/) -> the engine (kzkt/…)
components/ -> render/     (a resolved BoardViewState, one way)
a seam (storage/, store.ts, interaction/, cache.ts) -> its context's pure side
```

Forbidden directions should be explicit:

```txt
context  -> app
context  -> components
context  -> render
context  -> another context's storage/
context  -> shared/infra
context  -> React, Pixi, zustand, node:*
render   -> app
render   -> components
render   -> any store
store.ts -> render
```

ESLint's own list, `eslint-suppressions.json`, counts what breaks one of these today. Like the legacy list, it only gets shorter.

Two things make this stronger than the usual folder fence.

It names **packages**, not only folders. A rule listing internal paths would not stop a
pure module importing `react` or `pixi.js`, and for three phases nothing did — which is
how a guarantee turns out to have been a habit rather than a rule.

It is marked by **exclusion**: the impure seams are named and everything else is fenced.
That way it fails closed. A new file in a context is pure by default and has to earn its
exemption, where marking the pure side leaves anything outside the marked folder silently
unguarded.

Use allowlists for intentional exceptions instead of broad path access.

## Runtime Architecture

### Keep Route Layers Thin

Route `page.tsx` files load server data, parse inputs, and pass normalized props down.

`components/canvas/canvas.tsx` is the client boundary: it holds the chrome that is safe to prerender and pulls the board in beneath it with `next/dynamic` and `ssr: false`.

`components/canvas/board.tsx` creates the board view with `createBoardView` and disposes of it. The view, in `render/board-view.ts`, owns the Pixi `Application`. Nothing above `board.tsx` touches the renderer.

Canvas components should not know about routing, persistence, or app route structure.

### Keep The Renderer Downstream Of The Document

The store owns the document and emits a dirty-set. The renderer consumes it.

The renderer is never called into from the store, and the store never reads from the renderer. This is what makes a scene mutable headlessly — which is what makes `solve()` testable without a canvas.

### Keep The Simulation Deterministic

`solve()` is pure: same input, same output, no ambient state, no clock, no RNG unless seeded.

Do not add runtime LLM calls to the solver, findings, or any number the user sees. The language layer reads the deterministic layer's output; it never feeds it. Keeping that boundary sharp is what stops a model's plausibility from leaking into the maths.

### Keep LLMs In Authoring Workflows

LLMs belong in authoring and build-time workflows by default.

Generated content is a candidate, not trusted app state. It must pass generator-side validation, app-side Zod validation, and human approval before publishing.

Registry content lives in `packages/kzkt/registry/*.yaml` and is compiled into a typed module at build time by `scripts/build-registry.ts`.

Build-time scripts can use local filesystem access. Runtime code cannot — `packages/kzkt/registry/` sits outside the bundle graph, and reaching it at request time would put the engine behind a server round trip, which invariant 12 forbids.

Authoring schemas may be shaped for LLM or tool constraints. Runtime schemas should be shaped for app correctness.

Keep authoring imports out of runtime modules and enforce this with import-boundary rules.

## Tests

### Test Pure Logic Near The Code

Pure logic in the engine (`packages/kzkt/src`) and in each context of `src/` gets focused Vitest coverage near the code.

Route Handlers get tests when they parse inputs, branch on status codes, stream, or touch filesystem/auth.

Every bug fix should get the smallest test that would have caught it.

### Use Playwright For User Workflows

Playwright covers cross-component user workflows, persistence behavior, auth and route guards, and accessibility-critical flows.

Prefer role and name selectors.

Use `data-testid` only when accessible selectors are unstable or when the target is intentionally non-semantic.

E2E selectors that interpolate ids into CSS selectors must escape ids or use safer locators.

### Keep Test Style Consistent

Test names should state behavior, not implementation.

Test helpers should use domain verbs:

```ts
seedDesign(page, DESIGN_FILES.checkoutSync);
selectNode(page, "Payments");
openTrafficPanel(page);
```

Fixtures should be small and realistic.

Avoid `let` in tests too. Use arrays, reducers, helpers, or explicit setup unless mutation is genuinely the clearest way to model progression.

Comments in tests should explain setup constraints, environment behavior, or regression intent.

## Enforcement

### Classify Every Rule

Every style rule should have an enforcement category:

```txt
Lint-enforced
Test/script-enforced
Review-enforced
Legacy list
```

Do not imply a rule is automated when it is only a review preference.

### Current Enforcement Matrix

| Rule area                                   | Enforcement          | Gate or owner                      |
| ------------------------------------------- | -------------------- | ---------------------------------- |
| Formatting                                  | Test/script-enforced | `pnpm format:check`                |
| Import sorting                              | Lint-enforced        | `simple-import-sort/imports`       |
| Type-only imports                           | Lint-enforced        | `consistent-type-imports`          |
| No `let`                                    | Lint-enforced        | `no-restricted-syntax`             |
| No `any` in any context                     | Lint-enforced        | `no-explicit-any`                  |
| No non-null assertions                      | Lint-enforced        | `no-non-null-assertion`            |
| Engine purity boundaries                    | Lint-enforced        | `no-restricted-imports`            |
| Store stays renderer-agnostic               | Lint-enforced        | `import/no-restricted-paths`       |
| Renderer reads no store                     | Lint-enforced        | `import/no-restricted-paths`       |
| No reach into another context's `storage/`  | Lint-enforced        | `import/no-restricted-paths`       |
| Server components do not reach the renderer | Test/script-enforced | `BD001`                            |
| Server-only modules marked as such          | Test/script-enforced | `BD002`                            |
| The allow-lists name files that exist       | Test/script-enforced | `BD003`                            |
| Only the env module reads `process.env`     | Test/script-enforced | `BD004`                            |
| Only the ladder calls the plain `solve`     | Test/script-enforced | `BD005`                            |
| A menu is a ChooseMenu or an ActionMenu     | Test/script-enforced | `BD006`                            |
| The engine has no clock, RNG or I/O         | Test/script-enforced | `PU001`                            |
| Project rule catalog                        | Test/script-enforced | `pnpm check:style-rules`           |
| Full gate                                   | Test/script-enforced | `pnpm check`                       |
| Every commit                                | Test/script-enforced | `.husky/pre-commit`                |
| Registry files match the schema             | Test/script-enforced | `pnpm build:registry`, at build    |
| Zod parsing at HTTP/route boundaries        | Test/script-enforced | `ZD001`, `NX001`, `NX002`          |
| Static JSON Zod parsing                     | Test/script-enforced | `ZD002`                            |
| No broad or double assertions               | Test/script-enforced | `CS001`, `CS002`                   |
| Result pattern                              | Test/script-enforced | `CS004`                            |
| No raw error message on a screen            | Test/script-enforced | `CS022`                            |
| Exported helper signatures                  | Test/script-enforced | `CS006`, `CS007`                   |
| File size budget                            | Test/script-enforced | `CS011`                            |
| Function length                             | Reported at `info`   | `CS012`                            |
| Interchangeable parameter lists             | Test/script-enforced | `CS015`                            |
| Comment path references resolve             | Test/script-enforced | `CS013`                            |
| Callback props named `onEvent`              | Test/script-enforced | `PR001`                            |
| Predicate-shaped booleans                   | Test/script-enforced | `PR002`, `PR003`                   |
| Complex conditions                          | Test/script-enforced | `PR004`                            |
| Inline JSX callback shape                   | Test/script-enforced | `PR005`                            |
| A JSX prop takes a named value              | Test/script-enforced | `PR006`                            |
| Component declaration and file order        | Test/script-enforced | `RC001`, `RC002`, `RC003`, `RC008` |
| React named imports                         | Test/script-enforced | `RC009`                            |
| React Hook Form for real forms              | Test/script-enforced | `RC004`, `RC005`                   |
| Server Action vs Route Handler use          | Test/script-enforced | `NX003`, `NX004`                   |
| Accessibility semantics                     | Test/script-enforced | `AX001`, `AX002`, `AX003`          |
| Comments earning their keep                 | Test/script-enforced | `CS003`, `CS005`, `CS008`          |
| Magic timer/threshold literals              | Test/script-enforced | `CS009`                            |
| Extensible branch registries                | Test/script-enforced | `CS010`                            |
| Zustand components select slices            | Test/script-enforced | `ST001`                            |
| React state/effect ergonomics               | Test/script-enforced | `ST002`, `ST003`, `ST004`          |
| No word that the glossary retires           | Test/script-enforced | `CS016`                            |
| Names finish themselves                     | Test/script-enforced | `CS014`                            |
| A verb at the start of each function        | Test/script-enforced | `CS018`                            |
| A unit or a kind on each number             | Test/script-enforced | `CS017`                            |
| No boolean that switches a formula          | Test/script-enforced | `CS019`                            |
| No function that only wraps a lookup        | Test/script-enforced | `CS020`                            |
| Text sizes from the type scale              | Test/script-enforced | `CS021`                            |

### Code-Style Rule Catalog

`pnpm check:style-rules` is the project-specific style checker. It covers rules that are too semantic for stock ESLint:

| Family | Scope                                                                                                                                  |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `CS`   | assertions, exported helper signatures, Result shape, comments, literals, branch shape, size budgets, parameter lists, lookup wrappers |
| `RC`   | exported component declarations, file order, form conventions                                                                          |
| `PR`   | callback prop names, boolean names, JSX condition shape, inline callback shape, calls in props                                         |
| `ST`   | Zustand selector shape, derived state, pending UI state, hook return shape                                                             |
| `NX`   | App Router search/params boundaries, Server Action naming, client mutation fetches                                                     |
| `ZD`   | raw JSON and static JSON boundary parsing                                                                                              |
| `AX`   | clickable semantics, image alt text, icon-button names                                                                                 |
| `BD`   | the server/client boundary ESLint cannot see, and the one reader of `process.env`                                                      |
| `PU`   | the engine's purity — no clock, RNG, I/O or storage, at the call level ESLint's import fence cannot see                                |

Use `pnpm check:style-rules --family RC` to run one family while iterating, and
`--quiet` to print only failures — which is what the pre-commit hook does.

Ported from an earlier project. Two families changed on the way in, and the reasoning is
the point rather than the bookkeeping:

- **`CT` was dropped.** It checked that the earlier project's badge and module catalogs
  stayed in sync. There is no analogue here, and a rule that matches nothing is
  worse than no rule — it reads as coverage.
- **`BD` was rewritten.** The original fenced Studio and Supabase. The boundary
  that matters here is the server/client one, and it is worth a script
  specifically because ESLint cannot express it: whether importing `@/render` is
  a mistake depends on whether the importing file carries `"use client"`, which
  is file _content_, not a path pattern. Import boundaries that are expressible
  as path patterns stay in ESLint, where they belong.

### Write Rules Against The Thing, Not A Proxy

A rule that tests something merely _correlated_ with the violation will flag correct code. Six in this checker did:

```txt
RC004  "has a <form>"                for "is a real form"
CS004  "is named ok"                 for "uses the competing Result shape"
CS005  "starts with Load"            for "restates the line below"
CS009  "is a numeric literal"        for "is an unexplained duration"
ZD001  "calls .json()"               for "consumes JSON unparsed"
ST003  "file mentions useTransition" for "this component uses it"
```

The tell is that the fixed version trips the rule as loudly as the broken one.

Check the **exemptions** as well as the predicates. `ST003` failed the other way round: its proxy sat in the escape hatch, so instead of crying wolf it went quiet, and one component adopting `useTransition` excused every sibling in the file. A rule that stops firing is the harder failure to notice.

A false positive is not the smaller failure. A rule that fires on correct code gets worked around — renamed, restructured, or disabled — and takes the checker's credibility with it. `CS004` was silenced by renaming a function that was already correct.

Prefer a rule that misses over one that cries wolf, and say so in the comment when you settle for the former. Every rule gets both cases in `scripts/check-code-style.false-positives.test.ts`: the correct construct and the wrong one it resembles.

### The Legacy List

`scripts/check-code-style.legacy.json` holds the findings that a rule found on the day that it landed. The checker reports a listed finding as `info`, with `[legacy list]` after its message, so the debt still prints.

An entry has a rule, a file, a name and a count. A rule that names the subject of a finding, as PR004 names the function around a condition, lists that name. A rule that names no subject lists the file, with an empty name. A finding past the count fails, so a new break fails at once.

The list only gets shorter. An entry that its rule no longer finds as many times fails the check. `pnpm check:style-rules --prune-legacy` lowers each entry to what the whole tree finds, removes an entry at zero, and writes the file in key order. It cannot add an entry or raise a count. Only an edit by hand can do that, and review sees it.

A rename moves a finding to a new name, and the list does not follow it. The old entry fails as stale and the new name fails as unlisted. So a rename of a listed function repairs its break too.

### Use ESLint For Code Shape And Imports

Use ESLint for syntax and import rules:

```txt
import boundaries
no let
no any
no non-null assertions
restricted imports
type-only imports
component declaration constraints where practical
```

Import-boundary rules should be hard errors once added.

Prefer explicit allowlists over broad path access.

### Use Tests And Scripts For Repo Contracts

Use tests and scripts for behavior and repo-specific contracts:

```txt
registry files parse and satisfy the schema
the projection round-trips
authorization: one user cannot read another's design
the generated registry matches packages/kzkt/registry/*.yaml
```

Prefer small custom scripts for repo contracts that generic ESLint cannot express cleanly.

### Use Review For Semantic Judgment

Use review enforcement for semantic judgment:

```txt
meaningful names
component extraction
comments earning their keep
whether a boolean is complex enough to name
whether an abstraction helps
```

Review-enforced rules should still be written concretely enough that reviewers can point to examples.

### Enforce New Code First

New code follows the rule immediately.

When a rule lands, its existing violations go on the legacy list, and a change that touches one repairs it. A runtime bug does not go on the list.

Repair a runtime bug or a boundary leak directly. Do not put it on the legacy list.

If we write that a rule must be enforced, the same change should add or update the ESLint rule, script, test, or CI gate.

Avoid warning-only standards in CI. Either enforce as an error or document the rule as review-only until ready.
