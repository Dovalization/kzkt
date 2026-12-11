# The KZKT design file format

**Version `sdc/design@2`.** Status: implemented.

This is a **specification**, not a rationale document. It says what a conforming file
looks like and what a conforming reader and writer must do. The reasoning behind each
rule — the options weighed and rejected — is in `docs/roadmaps/19-the-file-format.md` under "Settled at
scoping" for `@1` and in `docs/roadmaps/31.5-one-file.md` for what `@2` changed, and the direction
it serves is `docs/evidence/git-native.md`. Where this document and those disagree about a rule,
this one is wrong and should be fixed.

It is public API. Files in this format live in repositories that outlive the build that
wrote them, so a field named wrong is named wrong for years.

## Conformance language

**MUST**, **MUST NOT**, **SHOULD** and **MAY** carry their usual force. A **reader** is
anything that parses these files; a **writer** is anything that produces them. KZKT's app
and its CLI are both, and are two independent implementations of this document — that is
the point of writing it down.

---

## 1. A design is one file

A design is **one file, named `<name>.design.yaml`**, and it MAY sit anywhere in a tree:

```
infra/checkout/
  deployment.yaml               # the manifests this design is about — not ours
  service.yaml
  write-path.design.yaml        # the design, entire
```

- The extension is fixed and is a DOUBLE extension: `.design.yaml`. A writer MUST NOT
  vary it.
- The `<name>` is free. It MAY be anything a git path admits, and it carries no meaning
  beyond being the design's identity (§3) — in particular it is not the design's `title`,
  which is inside the file and may say anything.
- A file named exactly `.design.yaml` is NOT a design. It would name the design `""`,
  which §3 cannot spell, and two of them in one repository would be one design.
- The containing directory MAY be named anything and MAY hold anything else, including
  other designs. Nothing groups a design with a directory.
- Moving a design is moving the file. `git mv` carries the history.

### The three sections, and the two that used to be files

The file holds the architecture, the traffic it is asked to carry, and where the nodes
sit. Through `@1` those were three files, justified as "three invariants made physical" —
and the justification was a category error. **Both invariants are about the MODEL**, and
both hold exactly as they did:

| Section                    | Holds                   | The invariant, and where it lives                                                          |
| -------------------------- | ----------------------- | ------------------------------------------------------------------------------------------ |
| `nodes`, `edges`, `groups` | The architecture        | —                                                                                          |
| `workload`                 | The traffic asked of it | Invariant 4 — the workload is not a field on the design, and a reader MUST NOT make it one |
| `layout`                   | Where the nodes sit     | Invariant 5 — no `layout:` key is a valid, simulable design                                |

- A reader MUST accept a design with no `layout:`. The design is complete and simulable
  without one.
- A reader MUST accept a design with no `workload:`, and MUST NOT invent one. Such a
  design parses; it cannot be solved. A checker MUST report the missing section by path
  and decline to check, rather than substituting a default workload.
- A reader MUST NOT expose the workload as part of whatever model it builds for the
  design. A file is a container; the invariant is about the type.

### `layout` is generated content, and cannot be collapsed

A `.gitattributes` line can mark a whole FILE generated, so a provider folds it in review
by default. There is no partial-file equivalent, so co-locating the layout gives that up.

What replaces it is that the layout mostly stops changing: **coordinates are integers**
(§6), and KZKT's board snaps to a grid, so a drag that ends where it started produces no
diff at all. A rearranged board is still a real diff on a real file, and that is the cost
this format accepts to be one file.

---

## 2. Discovery

To find the designs in a tree:

1. Glob `**/*.design.yaml`.
2. Parse each candidate far enough to read its top-level `schema` key.
3. Keep the ones whose `schema` matches `sdc/design@` followed by a positive integer.

Discovery is **content-based, not name-based**. Another tool may own a `*.design.yaml`;
the `schema` line is the only thing that can answer whether a file is ours. A reader MUST
NOT treat a file as a design on the strength of its path.

A reader MUST NOT fail the whole discovery because one candidate did not parse. A file
that is not ours is skipped silently; a file that claims `sdc/design@N` and then fails to
parse is reported by path and skipped.

---

## 3. A design has no id — its path is its identity

There is no `id` field. The design's identity is **the path of the file without its
extension**, within its repository — `systems/checkout.design.yaml` is the design
`systems/checkout`.

A reader MAY use that name wherever it needs to refer to a design without a file: a URL,
a report, a configuration key. The two directions MUST be exact inverses, so that a name
round-trips to the same path it came from.

- A writer MUST NOT emit an `id` key at the top level of the document.
- A reader MUST drop one if present, under the unknown-key rule (§4.6).
- Copying the file produces **two designs**. That is what a copy is. No reader owes
  anyone a duplicate-id check, because there are no ids to duplicate.
- Renaming or moving the file is the design moving. Git's rename detection carries its
  history; nothing inside the file changes.

This applies to the design document only. Nodes, edges, groups and traffic segments all
carry ids, and those ids are the keys the format is built on (§4.3).

---

## 4. Rules the whole file obeys

### 4.1 Encoding and layout

- UTF-8, no byte-order mark.
- LF line endings. A writer MUST NOT emit CRLF; a reader MUST accept it.
- One trailing newline at end of file, and no other trailing whitespace.
- Two-space indentation.
- Block style throughout. A writer MUST NOT emit flow mappings or sequences, except for
  the empty collections `{}` and `[]`, which block style cannot express.
- No anchors, no aliases, no tags, no directives, no document separators. One YAML
  document per file.

### 4.2 Field order is schema declaration order

Keys within a mapping are emitted in the order this document declares them (§5, §6, §7) —
**not alphabetically**. Alphabetical order puts `carries` above `fanout` above `from`,
which reviews badly and reads worse.

- A writer MUST emit declared keys in declaration order, omitting absent optional ones.
- A reader MUST NOT depend on key order. Order is a property of the file, not of the
  document.

This is the one rule where the file deliberately diverges from `toCanonicalDesignForm`,
which sorts keys recursively. The two serve different questions — "are these the same
design" versus "what does this look like on disk" — and both are deterministic, which is
the only property the file needs from canonicalisation.

### 4.3 Arrays of id-bearing elements are maps keyed by id

Every collection whose elements carry a string `id` is an **array in memory and a mapping
on disk**, keyed by that id, with the id **not repeated** in the value:

```yaml
nodes:
  a3f2b1c8-5d90-4e11-8f3a-2c7b91e04d16:
    component: service.app
    replicas: 3
    params:
      rpsPerReplica: 800
```

This applies to exactly these collections:

| Collection          | Keyed by            |
| ------------------- | ------------------- |
| `nodes`             | `NodeInstance.id`   |
| `edges`             | `Edge.id`           |
| `groups`            | `Group.id`          |
| `workload.segments` | `TrafficSegment.id` |
| `workload.profiles` | profile `id`        |

- A writer MUST NOT emit an `id` key inside such a value.
- A reader MUST reconstruct each element's `id` from its key.
- Keys MUST be unique within their mapping. A duplicate key is a parse failure naming the
  file, the collection and the key. (YAML permits duplicates; this format does not.)
- `layout` is keyed by node id and is NOT one of these: its entries have no `id` to
  reconstruct, because a hint is not an element of the design.

This is the single decision that lets plain `git merge` be mostly-correct on a design with
no custom merge driver, and it is only safe because of two properties decided for other
reasons: params are sparse (invariant 3), so two branches touching different params of one
node produce disjoint diffs; and ids are UUIDs, so two branches each adding a node cannot
collide on a key.

**Arrays of plain strings stay arrays**, in their original order: `groups[].children`,
`groups[].tags`, `meta.tags`, `nodes[].owners`, `edges[].carries`. They have no key to sort
on and their order may mean something.

### 4.4 Key order wherever the keys are data

§4.2 orders the keys this document declares. Every other mapping is keyed by data — a node
id, a param name, a segment id — and those keys are emitted in **ascending order of their
UTF-16 code units**, the ordering JavaScript's `<` operator gives and the one a byte-wise
comparison of UTF-8 gives for the same strings.

The rule covers every one of them:

| Mapping                                                           | Keys are       |
| ----------------------------------------------------------------- | -------------- |
| `nodes`, `edges`, `groups`                                        | element ids    |
| `segments`, `profiles`                                            | element ids    |
| `nodes[].params`                                                  | param names    |
| `nodes[].provenance`, `edges[].provenance`, `workload.provenance` | field names    |
| any `bySegment` mapping (§5.8)                                    | segment ids    |
| retained layout extras (§6)                                       | renderer's own |

A writer MUST NOT use a locale-sensitive collation. Locale-dependent ordering is the
classic way two conforming implementations produce different bytes for the same document,
and this format exists to be implemented more than once.

### 4.5 Numbers

- Every number in these files is an IEEE-754 double.
- Non-finite numbers (`NaN`, `Infinity`, `-Infinity`) are **refused**, at parse and at
  write, naming the path that held one. YAML can spell them; this format cannot carry
  them, because a value that compares inconsistently is worse than one that is rejected.
- `-0` normalises to `0` on write.
- A writer MUST emit the **shortest decimal that round-trips** to the same double: no
  trailing zeros, no leading `+`, no leading zeros beyond a single `0`, and an exponent
  only where the shortest form has one (magnitude at or above 1e21, or below 1e-6).
- A reader MUST NOT alter a number it did not have to touch.

Number formatting is the most likely place for two implementations to disagree on bytes.
It is specified this tightly on purpose, and the golden files in `tests/format/golden/`
are the shared fixture that proves agreement.

### 4.6 Unknown keys are dropped

**Everywhere but `layout`**, a key this version does not define is discarded at parse. What you parse is all that exists — no hidden payload rides through a round trip,
and no older build silently re-emits a field it did not understand.

A reader SHOULD report dropped keys where a human will see them (a warning, not a failure),
because a dropped key is usually either a typo or a file from a newer build (§8).

**`layout` is the exception** (§6). Its entries are open, and unknown keys are carried
through unchanged.

### 4.7 Strings

A writer MUST double-quote a string scalar unless it is safe as a plain scalar, and a
string is safe when all of the following hold:

- it is non-empty;
- it matches `^[A-Za-z0-9][A-Za-z0-9 _.\-/@]*$`;
- it does not end with a space;
- it is not one of `true`, `false`, `null`, `yes`, `no`, `on`, `off`, `y`, `n`, `~`, in any
  case; and
- it would not parse as a number.

A string containing a newline MUST be emitted as a literal block scalar (`|`). Escapes
inside a double-quoted scalar are the YAML standard set.

### 4.8 Nothing here may hold a secret

A **param key that names a secret is refused, at parse and at write**, naming the key and
the node that carries it.

The check is on **keys**, in `nodes[].params` and nowhere else — the one open key space in
the format. Everywhere else the keys are this document's own, and none of them is a
credential.

Compare a key by its lowercase form with `-`, `_` and `.` removed. It is refused when that
form **contains** any of:

```
password  passwd  passphrase  secret  credential  apikey  apitoken
accesskey  accesstoken  privatekey  authtoken  refreshtoken
bearertoken  sessiontoken
```

or when it **equals** any of:

```
key  token  auth  authorization
```

**The two tiers are not decoration.** A refusal blocks a save, so a false positive is not a
warning anyone can dismiss — it is a design that cannot be stored. The words in the second
list are ordinary as part of a longer name and suspicious only alone: `keySkew` is a real
param on a shipped component, `tokenBucketSize` is what a rate limiter would declare, and
`authorizationTimeoutMs` is what a payments design would. A single substring list refuses
all three.

This is deliberately a check on keys and **not a scan of values**. A value scanner is a
heuristic that both misses things and cries wolf, and shipping one would imply a guarantee
this format cannot make. The honest claim is _there is nowhere here that a secret belongs_,
and this check enforces exactly that claim and no more. Text params never reach the solver
(invariant 10), so no field in this schema has a credential as its purpose.

---

## 5. The design

### 5.1 Top level

| Key          | Type               | Req | Since |
| ------------ | ------------------ | --- | ----- |
| `schema`     | `"sdc/design@N"`   | ✓   | @1    |
| `meta`       | mapping, §5.2      |     | @1    |
| `title`      | string             | ✓   | @1    |
| `scenarioId` | string             |     | @1    |
| `nodes`      | id-keyed map, §5.3 | ✓   | @1    |
| `edges`      | id-keyed map, §5.4 | ✓   | @1    |
| `groups`     | id-keyed map, §5.6 |     | @1    |
| `workload`   | mapping, §7        |     | @2    |
| `layout`     | mapping, §6        |     | @2    |
| `routes`     | mapping, §6.1      |     | @2    |

`nodes` and `edges` are required and MAY be empty mappings (`{}`). Every design is
simulable (invariant 6); there is no completeness gate anywhere in this format.

**`layout` and `routes` are last, and a writer MUST emit them last, in that order.**
They are the generated half of the file: a reader scanning a diff reaches the end of what
somebody designed before the coordinates start, and a rearranged board does not push a
semantic hunk down the page. `routes` follows `layout` because a route is read against the
positions it was fixed between.

**`routes` was added within `@2` rather than bumping the version**, and §4.6 is why that is
safe: it is a sidecar, so a reader that does not know the key drops it and still has a valid
design that draws — invariant 5 is exactly this property. **The version bumps when the
SEMANTIC content changes, not when a droppable sidecar gains a key.**

There is no `id` key (§3). There is no registry version, and there MUST NOT be one
(§5.7).

### 5.2 `meta`

Free-form provenance. Nothing in the engine reads it, and no reader may behave differently
because of it.

| Key            | Type             | Written when                         |
| -------------- | ---------------- | ------------------------------------ |
| `title`        | string           | never by KZKT — `title` is top-level |
| `author`       | string           | never by KZKT                        |
| `license`      | string           | never by KZKT                        |
| `tags`         | array of strings | never by KZKT                        |
| `writtenBy`    | string           | on migration only, §8.4              |
| `migratedFrom` | string           | on migration only, §8.4              |

A writer MUST NOT stamp `writtenBy` on an ordinary write. Stamping every write would dirty
every design file in a repository on every KZKT upgrade, with a diff carrying no semantic
content — the exact review noise the layout split exists to avoid.

`writtenBy` and `migratedFrom` describe the **file**, not the design. A reader MUST accept
them and MUST NOT require them to survive into whatever model it builds: a design loaded,
edited and written back is a fresh write of current content, and "the file this came from
had been migrated" is history about a file that no longer exists in that form.

### 5.3 `nodes`

Keyed by node id. Each value:

| Key          | Type                                   | Req | Since |
| ------------ | -------------------------------------- | --- | ----- |
| `component`  | string — a `ComponentDefinition` id    | ✓   | @1    |
| `label`      | string                                 |     | @1    |
| `replicas`   | number                                 | ✓   | @1    |
| `autoscale`  | mapping, §5.3.1                        |     | @5    |
| `params`     | mapping, string → number\|string\|bool |     | @1    |
| `provenance` | mapping, §5.5                          |     | @1    |
| `observed`   | mapping, §5.3.2                        |     | @6    |
| `owners`     | array of strings                       |     | @1    |

**`params` is sparse, and MUST stay sparse.** Only values the user actually set appear.
An absent key resolves to the component's default at solve time (invariant 3). A writer
MUST NOT write a resolved default into a file: doing so breaks both the improve-defaults-
retroactively property and, more urgently for this format, the disjoint-diff property that
makes git merge work on §4.3's maps.

`component` names an id in the registry the _reader's engine_ ships (§5.7). A design whose
component id no reader recognises still parses; it is an integrity problem, reported by the
checker, not a parse failure.

**The keys of `params` are registry references too** (§4.3), and the same sentence covers
them: a key the named component does not declare — or a value of the wrong kind for the one
it does — parses, and the checker reports it. Both are silently inert at solve time by
design, since `applyField` drops an override the component has nowhere to put rather than
fabricating somewhere to put it; the checker is what stops that silence reaching a user
who thinks they have set something. This is also why `params` cannot be closed by the
schema: the reader's registry is the only thing that knows what the keys mean, and a
document written against a richer registry has to survive the trip.

**A registry rename can therefore reach into this format, and `@4` is the first one that
did.** `serviceTimeMs` on a node meant the p50 and never said so, which is exactly what let
a stated median silently invent a tail; it is `serviceTimeP50Ms` now, beside a
`serviceTimeP99Ms` that did not previously exist.

That is worth stating as a rule rather than an incident, because the paragraph above says
param keys are the registry's and the version above the file is the format's — so it is not
obvious which one owns a rename. The format does, and the test is the one this section
already gives: **a key nothing resolves is not inert enough to ignore.** The checker reports
it and the solver quietly uses the component's own default instead, so a design left at the
old spelling means less than it did. Repairing that is what a migration is for, and there is
no other mechanism that reaches a file somebody wrote last year.

The bound on it: a version moves only for designs that actually named the renamed key.
Everything else keeps the version it had, which is what stops a rename affecting a handful
of files from making the whole corpus unreadable to a fixed build.

#### 5.3.1 `autoscale`

| Key                 | Type             | Req | Since |
| ------------------- | ---------------- | --- | ----- |
| `maxReplicas`       | integer ≥ 1      | ✓   | @5    |
| `targetUtilisation` | number in (0, 1] |     | @5    |

**Absent is a FIXED fleet, and that is a claim rather than an unset field.** A fixed fleet
answers a spike by shedding; an autoscaled one answers it by growing. Both are real
deployments, so the document says which, and a document that says nothing means the one it
meant before `@5` existed.

`replicas` becomes the floor and does not change meaning: it is still what the node always
has, and a fleet never drops below it. `maxReplicas` is required — an autoscaler with no
ceiling is not a thing anyone deploys, and a user cannot tell a fleet that is coping from
one that has run out of room without it.

`targetUtilisation` absent takes the engine's own notion of comfortable. A reader MUST NOT
assume a particular figure for it: it is an engine constant, not a format one, and a
document that depends on its value should state it.

#### 5.3.2 `observed`

| Key         | Type    | Req | Since |
| ----------- | ------- | --- | ----- |
| `rps`       | number  |     | @6    |
| `p50Ms`     | number  |     | @6    |
| `p50LowMs`  | number  |     | @6    |
| `p50HighMs` | number  |     | @6    |
| `p99Ms`     | number  |     | @6    |
| `requests`  | integer |     | @6    |

What production shows at this node: the rate of requests that enter it, and the p50 and the
p99 of its response time in milliseconds. An import from traces writes these figures, and a
user can type them from a dashboard.

**A reader MUST NOT give `observed` to its engine.** The figures are an output of the real
system, not an input of the model. A reader shows them beside its own figures for the same
node. A solve gives the same answer when the mapping is present and when it is absent.

Each key is optional, and a writer MUST NOT write a key that nobody observed. `rps` is on
each node and not once on the design. So a reader can compare the two latencies of a node
only where the rate of the model agrees with the observed rate of that node.

`requests` is how many requests gave a time to `p50Ms`. It is 1 or more.

`p50LowMs` and `p50HighMs` are the 90% interval of that median. Put the `n` times in order. Let
`B` be binomial with `n` and ½. Then `k` is the largest rank for which `P(B ≤ k − 1) ≤ 0.05`.
The interval goes from the `k`-th time to the `(n + 1 − k)`-th time, and it holds the median of
the system with a probability of 90% or more. For 4 requests or fewer, no rank meets the
condition. A writer writes the two keys together, or neither of them.

The three keys describe the requests behind `p50Ms`. **A writer that changes `p50Ms` MUST remove
`requests`, `p50LowMs` and `p50HighMs`**, because they no longer describe it. When the p50 of a
reader is inside the interval, its difference from `p50Ms` is not evidence of an error.

### 5.4 `edges`

Keyed by edge id. Each value:

| Key              | Type                                                 | Req | Since |
| ---------------- | ---------------------------------------------------- | --- | ----- |
| `from`           | `{ node: string, port?: string }`                    | ✓   | @1    |
| `to`             | `{ node: string, port?: string }`                    | ✓   | @1    |
| `mode`           | `sync` \| `async`                                    | ✓   | @1    |
| `awaited`        | boolean                                              |     | @1    |
| `carries`        | array of segment ids                                 |     | @1    |
| `fanout`         | per-segment number, §5.8                             | ✓   | @1    |
| `share`          | per-segment number, §5.8                             |     | @1    |
| `networkMs`      | number ≥ 0                                           |     | @3    |
| `timeoutMs`      | per-segment number, §5.8                             |     | @1    |
| `retry`          | per-segment retry policy, §5.8 / §5.9                |     | @1    |
| `circuitBreaker` | mapping, §5.10                                       |     | @1    |
| `fallback`       | `none` \| `stale_cache` \| `default_value` \| `shed` |     | @1    |
| `label`          | string                                               |     | @1    |
| `provenance`     | mapping, §5.5                                        |     | @1    |

`from.node` and `to.node` name node ids. An edge naming a node that does not exist parses
and is an integrity problem, not a parse failure — this is precisely the case plain text
merge can produce and only a checker can catch.

`carries` omitted means every segment. `share` absent means 1, not an even split.

`networkMs` is what crossing the link costs a caller before the far end has done anything,
and it is **the one numeric field on an edge that is not per-segment**. That is a claim
rather than an omission: propagation delay is a property of the link, and reads and writes
to the same replica in the same region pay the same round trip. Absent means zero, which is
the honest default for one rack and is the absence of a claim rather than a claim that the
network is free.

It is inside the `timeoutMs` budget, not added to it — a caller's timer starts when it
sends, so a `timeoutMs` at or below `networkMs` is a call that can never succeed.

### 5.5 `provenance`

Keyed by the name of the field that it describes. Each value is
`{ source: measured | derived | assumed }`.

| Source     | Meaning                                                                    | Since |
| ---------- | -------------------------------------------------------------------------- | ----- |
| `measured` | Somebody observed the value from outside.                                  | @1    |
| `derived`  | A tool computed the value from an observation.                             | @1    |
| `assumed`  | An import chose the value, because its input does not state one (ADR-040). | @6    |

A key names a setting in `params`, or one of these fields: `component` and `replicas` on a
node, and `from`, `to`, `mode` and `fanout` on an edge. On `workload` (§7) the key is `rps`.
A key that names no field parses, and a reader ignores it.

**An absent entry means that the document states the value.** A writer that changes a value
on behalf of a user MUST remove the entry of that field, because the value then rests on
the user and not on the earlier source.

There is no timestamp, deliberately — a wall clock inside a design changes
what the design compares as, and the one that used to be here recorded when the _import_
ran rather than when the value was _observed_, which cannot answer how stale a measurement
is.

### 5.6 `groups`

Keyed by group id. Each value:

| Key        | Type                       | Req | Since |
| ---------- | -------------------------- | --- | ----- |
| `label`    | string                     | ✓   | @1    |
| `tags`     | array of strings           | ✓   | @1    |
| `children` | array of node or group ids | ✓   | @1    |
| `parent`   | string                     |     | @1    |

`tags` and `children` keep their authored order (§4.3). `tags` is an open set; the
suggested values are `deployment`, `trust_zone`, `ownership`, `logical`, and a reader MUST
accept any string.

### 5.7 The design fixes no registry version

A design file MUST NOT declare which registry or engine version it was written against.

A design is sparse, so it needs a registry to be interpretable — but the version that
matters is **the reader's**, fixed where every other tool version is fixed: the workflow
file. `npx kzkt@1.4.0 check` is reproducible. A design fixing its own registry would mean
designs going stale in place, and every file in the repository needing an edit to adopt an
improved default — which is what invariant 3 exists to prevent.

### 5.8 Per-segment values

A value that may vary by traffic segment is either the bare value, or a mapping:

```yaml
fanout: 1 # uniform
fanout: # per segment
  bySegment:
    read: 1
    write: 150
  default: 1 # optional; used for segments not named
```

A writer SHOULD emit the bare form when the value is uniform. A reader MUST accept both.
Segment ids are an open set declared under `workload` (§7.1); a `bySegment` key naming a
segment no workload declares parses, and is a checker's problem.

### 5.9 `retry`

The per-segment value of `retry` is:

| Key        | Type                               | Req |
| ---------- | ---------------------------------- | --- |
| `attempts` | number                             | ✓   |
| `backoff`  | `none` \| `fixed` \| `exponential` |     |
| `jitter`   | boolean                            |     |
| `budget`   | number — fraction of base load     |     |

### 5.10 `circuitBreaker`

| Key              | Type           | Req     |
| ---------------- | -------------- | ------- |
| `errorThreshold` | number         | to `@6` |
| `openMs`         | number         | to `@6` |
| `halfOpenProbes` | number         |         |
| `openFraction`   | number, 0 to 1 |         |

Through `@6`, a breaker must state `errorThreshold` and `openMs`. From `@7`, each is optional, and
a breaker that leaves out either one takes `@7` (§8.2). So the inspector can add a breaker with its
open share only. A user who states that share states no timing.

`openFraction` is the only one of the four the solver reads. The other three describe
timing, and a closed-form steady state with no clock (invariant 1) cannot answer a question
about a moment. They are carried because they are true of the system being described.

---

## 6. `layout`

A mapping of node id → hint. Absent entirely when the design has no layout, which is
invariant 5 as a key you can not-have.

| Key     | Type    | Req | Meaning                                   |
| ------- | ------- | --- | ----------------------------------------- |
| `x`     | integer | ✓   | World-space position                      |
| `y`     | integer | ✓   |                                           |
| `layer` | number  |     | Paint order; higher is in front, absent 0 |

**A writer MUST round `x` and `y` to integers, and MUST NOT round `layer`.** A coordinate
is a position on a board, where a fraction of a unit is noise that churns the diff and
reads as a number nobody chose. `layer` is a paint order, where a fraction is the entire
signal — `layer: 1.5` is somebody putting a node between two others by hand, and rounding
it would silently restack their board.

A reader MUST accept a non-integer `x` or `y`. Rounding is a rule for writers; a
hand-edited file with `x: 128.5` is a valid design that a writer will tidy on its next
write. Refusing it would be a validation gate, which invariant 6 rules out.

**A layout entry is open.** Unlike every other mapping in this format, unknown keys under a
node's hint are **retained**, not dropped: renderer-specific extras (a grid cell, a sprite
variant, a collapsed flag) belong here, and a reader that rewrites the file MUST carry them
through unchanged. On emission, declared keys come first in the order above, then retained
keys in code-unit order (§4.4).

This is the exception to §4.6 and it is narrow on purpose. The drop-unknown rule protects
the _semantic_ content from carrying a payload nobody parsed; nothing under `layout` is
semantic, nothing gates on it, and deleting the key leaves a valid design.

A layout entry for a node id that does not exist is ignored. A node with no layout entry is
positioned by the reader however it likes.

---

### 6.1 `routes`

A mapping of **edge** id → route. Absent entirely when every edge is drawn by the generator, which is
every design written before this key existed.

**An editor that deletes an edge SHOULD delete its route.** An entry whose id names no edge says nothing about the design.
A reader SHOULD keep such an entry and write it back unchanged, so that a save does not change
what nobody changed. A formatter SHOULD remove it, and `kzkt fmt` does.

| Key    | Type                    | Req | Meaning                                  |
| ------ | ----------------------- | --- | ---------------------------------------- |
| `from` | `{ side, slot }`, below |     | Which side of the source the edge leaves |
| `to`   | `{ side, slot }`, below |     | Which side of the target it arrives at   |
| `via`  | sequence of `{ x, y }`  |     | Points the drawn path MUST pass through  |

`side` is one of `top`, `right`, `bottom`, `left`.

**`slot` names WHICH port on that side**, as a non-negative integer, counted in reading
order — top to bottom on `left` and `right`, left to right on `top` and `bottom`. It is
OPTIONAL, and absent means the generator chooses, which is what almost every edge has.

**A `slot` says that the user chose the port.** A writer MUST NOT emit a `slot` for a port
that the generator chose. `{ side }` alone means that the board chose. An editor MAY choose
again when the node under that end moves. `{ side, slot }` is the user's. An editor MUST NOT
choose again for that end, unless the user grabs that end again (ADR-039).

A side offers a fixed row of ports that do not move when an edge joins or leaves it, so a
slot names a place on the card rather than a position in a list of edges. A slot past the
end of the row clamps to the last port rather than being refused.

**`slot` requires `side`**, and the shape says so: it lives inside the `{ side }` mapping,
so there is no way to write one without the other. A slot on a side the generator chose
would be an index into a list that does not exist yet.

**Added within `@2` like `routes` itself**, on the same reasoning §4.6 records: a droppable
sidecar gaining a key is not a semantic change. An older reader parses `{ side, slot }` as
`{ side }` — it keeps the pin it understands and loses the one it does not, which is the
right degradation, and §4.6 says it SHOULD report the dropped key.

**Its own key rather than entries under `layout`.** `layout` means "where a node is" and is
keyed by node id; both id spaces come from one generator and nothing enforces that they
never collide. One record meaning two things is a bug that only appears once.

**Every part is optional, and absent means generated.** No `from` and the side is chosen
from where the other node sits; no `via` and the path is computed. A route MAY therefore be
an empty mapping, though a writer SHOULD omit the entry instead.

**A writer MUST round `via` coordinates to integers**, for the reason `layout` rounds its
own (§6): a waypoint is a pixel somebody dragged to, and sub-pixel precision only ever
produces a diff nobody caused.

**Unlike `layout`, this mapping does NOT carry unknown keys.** A layout hint is a loose
object because renderer-specific extras are its stated purpose; a route has no such purpose,
so §4.6's ordinary rule applies and an unknown key is dropped.

**A fixed side overrides everything**, including the archetype's own list of sides and a
side already carrying the other direction. It is what the board settled on, written down,
and a generator quietly moving it back is worse than a board that looks briefly odd. A
fixed side that produces a questionable shape is a rule's business, not the format's —
invariant 7.

**`via` survives a move.** An editor SHOULD keep the `via` of an edge when one endpoint moves.
When both endpoints move together by the same delta, an editor SHOULD move the points by that
delta. When they move by different amounts, an editor SHOULD keep the points. The
user clears the points, with a straighten or an arrange. A move MUST NOT clear them.
_(Reversed 2026-09-10, ADR-039. The clause said "SHOULD drop an edge's `via` when either
endpoint moves rather than translating the points, which sounds kinder and produces a route
nobody chose." A bend that disappears on a move is the surprise that the edge model must
remove. A bend that shows an old position is the price. draw.io pays the same price.)_

## 7. `workload`

The load a design is asked to carry. Not part of the design (invariant 4) — a fixed input
to `solve()`, which is why it is a key you can delete and why a reader MUST hand it back
separately rather than as a field of the design.

| Key          | Type               | Req | Since |
| ------------ | ------------------ | --- | ----- |
| `rps`        | number             | ✓   | @2    |
| `segments`   | id-keyed map, §7.1 | ✓   | @2    |
| `profiles`   | id-keyed map, §7.2 |     | @2    |
| `provenance` | mapping, §5.5      |     | @6    |

`provenance` says what `rps` rests on. A manifest states no rate, so an import from manifests
writes `assumed`. An import from traces counts the requests, so it writes `measured`. An
engine MUST NOT read the mapping.

It carried a `schema` line of its own through `@1`, when it was a file. It has none now:
the file has one, and §8.3 no longer needs to say that two of them can differ.

`rps` is the headline user-facing figure. A traffic multiplier scales share-based segments
and leaves absolute ones alone.

### 7.1 `segments`

Keyed by segment id. These ids are what `edges[].carries` and every `bySegment` mapping in
the design refer to.

| Key            | Type                                     | Req | Since |
| -------------- | ---------------------------------------- | --- | ----- |
| `label`        | string                                   | ✓   | @1    |
| `source`       | node id where this segment enters        | ✓   | @1    |
| `rate`         | `{ share: number }` or `{ rps: number }` | ✓   | @1    |
| `kind`         | `read` \| `write`                        |     | @1    |
| `payloadBytes` | number                                   |     | @1    |
| `color`        | string                                   |     | @1    |

`source` is any node, not only a front door: batch and analytics traffic enters at a worker
or a scheduler. `kind` absent means `read` — every workload predates the field, and
requiring it would invalidate files to state what they already mean.

### 7.2 `profiles`

Keyed by profile id. Named presets a reader may offer.

| Key        | Type                                         | Req |
| ---------- | -------------------------------------------- | --- |
| `label`    | string                                       | ✓   |
| `rps`      | number                                       | ✓   |
| `segments` | id-keyed map of partial segments, overriding |     |

A profile's `segments` entries are **partial** — every key of §7.1 is optional, and the ones
present override that segment for this profile. The segment id is the key, so an override
always names what it overrides; a writer handed an override with no segment to attach it to
MUST refuse rather than drop or invent one.

---

## 8. Versioning

### 8.1 The four rules

0. **The schema bumps for every addition, and unknown keys are dropped** (§4.6).
   Migrations are therefore routine and mostly trivial, rather than rare and dramatic.
1. **A known older version migrates.** Migrations are a chain of pure functions shipped in
   the reader, and they never disappear. A reader that supports `@3` supports `@1` and `@2`
   forever.
2. **An unknown newer version fails by name**, and MUST NOT reach schema validation:

   > `infra/checkout/write-path.design.yaml` is `sdc/design@3`; this build understands up to
   > `sdc/design@2`. Upgrade `kzkt`.

   A mysterious validation failure on an unrecognised field is the failure mode this
   designs out, because the user will be someone whose colleague upgraded first.

3. **A migration is never silent.** A reader that migrated a document MUST report that it
   did, and from which version, so an app can offer to write it back rather than doing so
   behind the user.

### 8.2 A document declares the lowest version that can read it

The version in `schema` is a property of the **content**, not of the writer.

A writer MUST emit the lowest version able to express what the document actually contains.
`packages/kzkt/src/design/format/document.ts` implements this.
The hosted app, always latest, writing `sdc/design@3` into a repository whose CI is fixed
to `kzkt@1` would make our release their outage, on a file our own app produced. So it
does not.

Adding a field at `@3` does not touch a design that does not use it: that design still says
`@1`, and a fixed `kzkt@1` reads it correctly, forever. A build refuses exactly the
documents that genuinely use something it cannot understand.

Two consequences:

- **Every field records the version that introduced it** — the `Since` column in §5, §6 and
  §7. That table is load-bearing: a field whose introducing version is wrong produces
  documents older builds cannot read, or, worse, ones they read wrongly.
- **A declared version can go down**, when someone removes the last use of a newer feature.
  This reads oddly in a diff and is correct.

`@2` merged three documents into one, which no design can decline to use, so `@2` is the
floor: a document declares it unless something in it needs more. Four things ask for more:
`networkMs` on an edge takes `@3` (§5.4), either half of the service-time pair takes `@4`
(§5.3), and `autoscale` on a node takes `@5` (§5.3.1). So a design that prices no links,
states no service time and declares no policy still writes `@2`, and a build fixed before
any of those versions reads it.

The fourth is `@6`, and it has three clauses. A document takes `@6` when a node holds
`observed` (§5.3.2), when a `provenance` entry has the source `assumed` (§5.5), or when
`workload` holds a `provenance` (§7). A `measured` or a `derived` entry on a node or an edge
does not raise the version.

The fifth is `@7`. A document takes `@7` when a circuit breaker leaves out `errorThreshold` or
`openMs` (§5.10). Before `@7` both were required, and the solver reads neither.

Clauses are tested HIGHEST first — a document that needs `@7` is not asked whether it also
needs `@6`.

**This section stopped being advice and became code at `@3`**, which is worth recording
because the rule is easy to honour by accident while there is only one version. The writer
asks what the document contains and picks the lowest line that can express it; each new
version adds one clause, and the clause is the same sentence as the field's `Since` entry.

### 8.3 There is one version, because there is one file

Through `@1` the three files each carried their own `schema` line and their own chain, and
a `sdc/design@2` beside a `sdc/workload@1` was ordinary. There is one document now, so
there is one version, one chain and one line.

**`@1` is the one version this chain cannot carry forward, and the reason is a limit of
the mechanism rather than a decision.** A migration transforms one parsed value. `@1` was
three FILES, and no transform of the design document can fold in two files it was never
handed — so there is no `@1 → @2` step, and a reader MUST refuse an `@1` file rather than
accept it as a `@2` with its layout and workload silently gone. That refusal MUST say what
the file needs:

> this file is `sdc/design@1`; this build reads `sdc/design@2` and newer. `@1` was three
> files — `design.yaml`, `layout.yaml` and `workload.yaml`. `@2` is one: move the layout
> under `layout:` and the workload under `workload:`, dropping both `schema:` lines.

This is the only version that will ever be treated this way for a reason that was true
once: `@1` had no users outside the repository that defined it. A future version that
changes the file layout again owes its users a tool, not a message.

### 8.4 A migrated document loses its positions, and says so

A reader SHOULD retain a source position — line and column — for every value it parses, so
that a finding can point at `write-path.design.yaml:47` rather than at the file.

A **migration rewrites values, so the positions no longer describe the file**. A reader
MUST drop them rather than carry them approximately, and MUST annotate a report on a
migrated file at file level with one note saying so and naming the fix. A line number that
is sometimes wrong is worse than none: a user who follows one to the wrong field stops
trusting all of them and has no way to tell which kind they are looking at.

**A step that moves nothing is not a migration**, and a reader MUST NOT drop positions for
one. §8.1 rule 0 bumps the schema for every addition, and most additions are an optional
field — so the ordinary step is identity, and an older file still describes itself exactly.
Treating version distance alone as loss would take every annotation away from every file in
the world on the day an unrelated field shipped, which is the opposite of what this section
is protecting. It follows that such a file also reports no `migratedFrom`: there is nothing
to tell the user about, and under §8.2 the file is right to keep declaring what it
declares.

A reader that migrates and then writes the document back MUST record it in `meta` (§5.2):

```yaml
meta:
  writtenBy: kzkt@1.4.0
  migratedFrom: sdc/design@1
```

`@1 → @2` is the first migration this format has ever shipped, which is the reason the
version was bumped rather than redefined: the chain existed from `@1` and had never
carried a real step. `docs/roadmaps/31.5-one-file.md`.

`@4 → @5` adds an optional field and is identity, like `@2 → @3`. `@5 → @6` adds two optional
mappings and one value of an enumeration, and it is identity too. Three of the five steps in
this chain move nothing, which is the ordinary case rather than a curiosity: rule 0 bumps
the schema for every addition, and most additions are an optional field.

`@3 → @4` is the first step in the chain that actually transforms a document — `@2 → @3`
added an optional field and is identity — and it is the one that made the paragraph above
worth writing precisely. It renames a param key, so it moves a document that named it and
returns its argument for every document that did not, and the two get different answers from
this section: one loses its positions and reports `migratedFrom`, the other keeps both.

---

## 9. Comments are not preserved in v1

A reader MUST NOT be assumed to preserve YAML comments, and KZKT's writers do not.
Hand-annotate a design and the annotation is gone the next time an app writes that file.

A writer that did not itself author a file it is about to overwrite SHOULD say so before
the first such write, and SHOULD carry a visible mark for as long as that is true.

The consequence to carry forward: **inline suppression is foreclosed for v1.** A
`# kzkt-disable` comment that the app silently deletes on its next write is worse than no
suppression at all, so suppression lives in a configuration file instead
(`docs/roadmaps/23-kzkt-check.md`).

Preserving comments means surgical writes — patching the parsed document through YAML's
concrete syntax tree rather than emitting fresh text — which also makes the round-trip
property much harder to even state: "identity" becomes "identity modulo the formatting we
chose to keep". That machinery is not lost work; it is needed for **foreign** files —
Kubernetes YAML nobody's tool wrote — which is a genuinely different code path, and it gets
built there against the case that requires it.

---

## 10. What a consumer may assume

**May assume:**

- Round-tripping a document through a conforming reader and writer is **identity** — the
  same document, and byte-for-byte the same file.
- Two writers conforming to this document produce the same bytes for the same document.
- A design parses without its registry present. Component ids are resolved later.
- A parsed design is simulable. There are no required-but-empty fields, no validation gate,
  and no "configure this before continuing" state (invariant 6).
- Ids are opaque strings. They are UUIDs in practice; nothing may depend on that.

**May not assume:**

- That a design is _correct_. Text merge can produce an edge pointing at a node the other
  branch deleted. Parsing is not checking; `findIntegrityProblems` and the solver are.
- That `component` names something the registry has.
- That `bySegment` keys name segments the workload declares.
- That a `carries` entry names a declared segment.
- That every node has a layout entry, or that a file has a `layout` key at all.
- That key order, comments, or the absence of dropped unknown keys survive a write.

---

## 11. The compatibility promise

- A file valid at `sdc/design@N`, for N ≥ 2, will be readable by every future build,
  forever, through the migration chain. **The promise begins at `@2`** — `@1` is not
  readable, for the reason and with the remedy in §8.3, and that exception was taken while
  the format had no users outside this repository.
- A field, once shipped in a released version, is never repurposed. It may be deprecated
  and ignored; its meaning does not change.
- Removing a field is a migration, and the migration is shipped before the removal.
- The `Since` table is append-only.
- This document changes only by adding a version. A rule stated here for `@1` describes
  `@1` for as long as `@1` exists.

---

## 12. Decisions this document makes, flagged for the Phase 19 gate

Everything above except these follows from `docs/roadmaps/19-the-file-format.md`. These are calls the spec
had to make to be implementable, and are the ones to argue with:

1. **Key order is UTF-16 code-unit order, not locale collation** (§4.4).
   `toCanonicalDesignForm` uses `localeCompare`, which is locale-sensitive and therefore
   cannot be the file rule if two implementations are to agree.
2. **Number emission is fixed to shortest-round-trip** (§4.5). The milestone requires
   byte-stability and does not say how; this is the most likely place for a second
   implementation to diverge.
3. **`layout` entries are open where everything else drops unknown keys** (§6),
   because `LayoutHint` is a loose object today and renderer extras are its stated purpose.
4. **The secret-key list is enumerated, in two tiers** (§4.8). The milestone says
   "`password`, `secret`, `token`, `apiKey`, `credential` and friends", and a spec cannot
   ship "and friends". The tiers came from implementing it: a single substring list
   containing `key` and `token` refuses `keySkew`, which a shipped component declares
   today.
5. **`writtenBy` and `migratedFrom` do not survive into a reader's model** (§5.2). The
   milestone says a migration records that it happened and does not say for how long. The
   alternative — carrying them through an edit and a write-back — puts file provenance in
   the in-memory type for the sake of a line nothing reads.
