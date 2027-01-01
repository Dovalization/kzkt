# The KZKT design file format

**Canonical for the design file format.** It defers to `GLOSSARY.md` for the name of each domain term.

**Version `kzkt/design@2`.** Status: implemented. A writer declares `@2` only for a document that
uses what it adds, `ignore` (§8.2).

This is a **specification**, not a rationale document. It says what a conforming file
looks like and what a conforming reader and writer must do. The reasoning behind each
rule — the options weighed and rejected — is in `docs/roadmaps/19-the-file-format.md` under "Settled at
scoping" for `sdc/design@1`, in `docs/roadmaps/31.5-one-file.md` for what `sdc/design@2` changed,
and in `docs/roadmaps/61-one-name-for-each-thing.md` for the names of `kzkt/design@1`. The
direction it serves is `docs/evidence/git-native.md`. Where this document and those disagree
about a rule, this one is wrong and should be fixed.

The version line restarts at `kzkt/design@1`. The line before it, `sdc/design@1` to
`sdc/design@7`, is the subject of §8.3 and §8.5.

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

### The three sections, and the two former files

The file holds the architecture, the traffic it is asked to carry, and where the nodes
sit. Through `sdc/design@1` those were three files, justified as "three invariants made physical" —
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
2. Parse the first YAML document of each candidate far enough to read its top-level `schema`
   key. A `schema` key in a nested mapping, or in a later document, does not make a file ours.
3. Keep the ones whose `schema` is a kzkt design line: `kzkt/design@1`, `kzkt/design@2`
   and so on, with a positive integer after the `@`. The integer has no sign and no leading zero.
4. Also keep the ones whose `schema` is an older design line: `sdc/design@1`, `sdc/design@2`
   and so on.
   These files are ours from before the prefix changed (§8.3).

Discovery is **content-based, not name-based**. Another tool may own a `*.design.yaml`;
the `schema` line is the only thing that can answer whether a file is ours. A reader MUST
NOT treat a file as a design on the strength of its path.

A reader MUST NOT fail the whole discovery because one candidate did not parse. A reader
skips a file that is not ours, and it does not report it, with one exception. A reader MAY
report a skipped file that has a top-level `nodes` key, or a `schema` line with `kzkt` or
`sdc`. A checker MAY fail for such a file. A reader reports by path, and
skips, a file whose `schema` is a kzkt design line and that does not parse. A reader also
reports by path a file whose `schema` is an older design line and that does not read. It
MUST NOT skip that file in silence.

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

This applies to the design document only. Nodes, edges, groups and request classes all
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
    componentId: app-server
    replicas: 3
    params:
      replicaCapacityRps: 800
```

This applies to exactly these collections:

| Collection                | Keyed by           |
| ------------------------- | ------------------ |
| `nodes`                   | `NodeInstance.id`  |
| `edges`                   | `Edge.id`          |
| `groups`                  | `Group.id`         |
| `workload.requestClasses` | request class `id` |
| `workload.profiles`       | profile `id`       |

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

**Arrays of plain strings stay arrays**, in their original order: `groups[].childIds`,
`groups[].tags`, `groups[].owners`, `meta.tags`, `nodes[].owners`, `edges[].carries`. They
have no key to sort on, and their order can have a meaning.

### 4.4 Key order wherever the keys are data

§4.2 orders the keys this document declares. Every other mapping is keyed by data — a node
id, a param name, a request class id — and those keys are emitted in **ascending order of their
UTF-16 code units**, the ordering JavaScript's `<` operator gives and the one a byte-wise
comparison of UTF-8 gives for the same strings.

The rule covers every one of them:

| Mapping                                                           | Keys are          |
| ----------------------------------------------------------------- | ----------------- |
| `nodes`, `edges`, `groups`                                        | element ids       |
| `requestClasses`, `profiles`                                      | element ids       |
| `nodes[].params`                                                  | param names       |
| `nodes[].provenance`, `edges[].provenance`, `workload.provenance` | field names       |
| any `byRequestClass` mapping (§5.8)                               | request class ids |
| retained layout extras (§6)                                       | renderer's own    |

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
because a dropped key is usually either a typo or a file from a newer build (§8). KZKT's readers
name each one, with the nearest key that exists there. They do the same for an `entryNodeId` that
names no node: it stays as it is in the file, and a reader MUST NOT put another node in its place.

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
| `schema`     | `"kzkt/design@N"`  | ✓   | @1    |
| `meta`       | mapping, §5.2      |     | @1    |
| `title`      | string             | ✓   | @1    |
| `scenarioId` | string             |     | @1    |
| `ignore`     | list, §5.11        |     | @2    |
| `nodes`      | id-keyed map, §5.3 | ✓   | @1    |
| `edges`      | id-keyed map, §5.4 | ✓   | @1    |
| `groups`     | id-keyed map, §5.6 |     | @1    |
| `workload`   | mapping, §7        |     | @1    |
| `layout`     | mapping, §6        |     | @1    |
| `routes`     | mapping, §6.1      |     | @1    |

`nodes` and `edges` are required and MAY be empty mappings (`{}`). Every design is
simulable (invariant 6); there is no completeness gate anywhere in this format.

**`layout` and `routes` are last, and a writer MUST emit them last, in that order.**
They are the generated half of the file: a reader scanning a diff reaches the end of what
somebody designed before the coordinates start, and a rearranged board does not push a
semantic hunk down the page. `routes` follows `layout` because a reader reads a route
against the layout of its two nodes.

**A droppable sidecar that gains a key does not bump the version**, and §4.6 is why that is
safe. A reader that does not know the key drops it, and it still has a valid design that
draws. Invariant 5 is exactly this property. `routes` is such a sidecar. **The version bumps
when the SEMANTIC content changes.**

There is no `id` key (§3). There is no registry version, and there MUST NOT be one
(§5.7).

### 5.2 `meta`

Free-form provenance. Nothing in the engine reads it, and no reader may behave differently
because of it.

| Key            | Type             | Written when                         |
| -------------- | ---------------- | ------------------------------------ |
| `title`        | string           | never by KZKT — `title` is top-level |
| `description`  | string           | when a person writes it              |
| `author`       | string           | never by KZKT                        |
| `license`      | string           | never by KZKT                        |
| `tags`         | array of strings | never by KZKT                        |
| `writtenBy`    | string           | on conversion by `kzkt fmt`, §8.4    |
| `migratedFrom` | string           | on conversion by `kzkt fmt`, §8.4    |

`description` is text that a person writes. A writer takes the key out for a blank text. It is text for a person, and a
reader MUST NOT use it to decide anything. A reader that does not know the key drops it (§4.6), and the
design stays valid, so the key does not change the version.

A writer MUST NOT stamp `writtenBy` on an ordinary write. Stamping every write would dirty
every design file in a repository on every KZKT upgrade, with a diff carrying no semantic
content — the exact review noise the layout split exists to avoid.

`writtenBy` and `migratedFrom` describe the **file**, not the design. A reader MUST accept
them and MUST NOT require them to survive into whatever model it builds: a design loaded,
edited and written back is a fresh write of current content, and "the file this came from
had been migrated" is history about a file that no longer exists in that form.

### 5.3 `nodes`

Keyed by node id. Each value:

| Key            | Type                                   | Req | Since |
| -------------- | -------------------------------------- | --- | ----- |
| `componentId`  | string — a `ComponentDefinition` id    | ✓   | @1    |
| `label`        | string                                 |     | @1    |
| `notes`        | string                                 |     | @1    |
| `replicas`     | number                                 | ✓   | @1    |
| `autoscale`    | mapping, §5.3.1                        |     | @1    |
| `rateLimitRps` | number for each request class, §5.8    |     | @1    |
| `params`       | mapping, string → number\|string\|bool |     | @1    |
| `provenance`   | mapping, §5.5                          |     | @1    |
| `observed`     | mapping, §5.3.2                        |     | @1    |
| `owners`       | array of strings                       |     | @1    |

**`notes` is free text for the people who read the design**, for example where a figure came
from. A writer trims it at the two ends and does not write it empty. A reader MUST NOT let it
change a figure or a rule result (invariant 10). It is part of the document, so a change to it is
a change to the design. The same key on an edge (§5.4) has the same meaning. It was added to
`@1` in place, before the first release. A reader from before the key removes it with no warning.

Before the key, each component declared a text param `notes`. A reader MUST move a string in
`params.notes` to `notes` when it reads a file. The text goes after notes that the node already
has, with a blank line between them, and blank text goes. A writer then writes the moved form.

**`rateLimitRps` is the rate limit of the node**, in requests a second. The node admits
requests up to it and refuses the others at once, with no wait. Absent means no limit. A
value for each request class limits that class, and a bare value limits all of the traffic
of the node.

The field was added to `@1` in place, before the first release. A reader from before the
field removes the key with no warning, and a write by that reader does not keep it.

**`params` is sparse, and MUST stay sparse.** Only values the user actually set appear.
An absent key resolves to the component's default at solve time (invariant 3). A writer
MUST NOT write a resolved default into a file: doing so breaks both the improve-defaults-
retroactively property and, more urgently for this format, the disjoint-diff property that
makes git merge work on §4.3's maps.

`componentId` names an id in the registry that the _reader's engine_ ships (§5.7). A design
with a component id that no reader knows still parses. It is an integrity problem, which the
checker reports. It is not a parse failure.

**The keys of `params` are registry references too** (§4.3), and the same sentence covers
them: a key the named component does not declare — or a value of the wrong kind for the one
it does — parses, and the checker reports it. Both are silently inert at solve time by
design, since the solver reads only the params the component declares, with a value of the
declared kind; the checker is what stops that silence reaching a user
who thinks they have set something. This is also why `params` cannot be closed by the
schema: the reader's registry is the only thing that knows what the keys mean, and a
document written against a richer registry has to survive the trip.

**A registry rename can therefore reach into this format.** The format owns the rename. The
test is the one that this section already gives: **a key that nothing resolves is not inert
enough to ignore.** The checker reports it, and the solver quietly uses the default of the
component instead. So a design that keeps the old spelling means less than it did. A
migration repairs that. No other mechanism reaches a file that somebody wrote last year.
The conversion from `sdc/design@2`–`@7` renamed three param keys (§8.5).

The bound on it: a version moves only for designs that actually named the renamed key.
Everything else keeps the version it had. That stops a rename that affects a handful of files
from making the whole corpus unreadable to a fixed build.

**`owners` names the teams that own the node.** A node with no `owners` of its own takes the
`owners` of the NEAREST enclosing group that names some (§5.6). A node with no `owners`, in no
such group, has none. A reader that asks who owns a node reads `owners`. Two ends that have no
owners do not cross an ownership boundary.

#### 5.3.1 `autoscale`

| Key                 | Type             | Req | Since |
| ------------------- | ---------------- | --- | ----- |
| `maxReplicas`       | integer ≥ 1      | ✓   | @1    |
| `targetUtilisation` | number in (0, 1] |     | @1    |

**Absent is a FIXED fleet, and that is a claim rather than an unset field.** A fixed fleet
answers a spike by shedding; an autoscaled one answers it by growing. Both are real
deployments, so the document says which, and a document that says nothing means a fixed
fleet.

`replicas` becomes the floor and does not change meaning: it is still what the node always
has, and a fleet never drops below it. `maxReplicas` is required — an autoscaler with no
ceiling is not a thing anyone deploys, and a user cannot tell a fleet that is coping from
one that has run out of room without it.

`targetUtilisation` absent takes the engine's own notion of comfortable. A reader MUST NOT
assume a particular figure for it: it is an engine constant, not a format one, and a
document that depends on its value should state it.

#### 5.3.2 `observed`

| Key                | Type    | Req | Since |
| ------------------ | ------- | --- | ----- |
| `rps`              | number  |     | @1    |
| `latencyP50Ms`     | number  |     | @1    |
| `latencyP50LowMs`  | number  |     | @1    |
| `latencyP50HighMs` | number  |     | @1    |
| `latencyP99Ms`     | number  |     | @1    |
| `requestCount`     | integer |     | @1    |

What production shows at this node: the rate of requests that enter it, and the p50 and the
p99 of the latency of a whole request, in milliseconds. The latency includes the calls that
the node makes. An import from traces writes these figures, and a user can type them from a
dashboard. The own work of the node, without its calls, is `serviceTimeP50Ms` in `params`.

**A reader MUST NOT give `observed` to its engine.** The figures are an output of the real
system, not an input of the model. A reader shows them beside its own figures for the same
node. A solve gives the same answer when the mapping is present and when it is absent.

Each key is optional, and a writer MUST NOT write a key that nobody observed. `rps` is on
each node and not once on the design. So a reader can compare the two latencies of a node
only where the rate of the model agrees with the observed rate of that node.

`requestCount` is how many requests gave a time to `latencyP50Ms`. It is 1 or more.

`latencyP50LowMs` and `latencyP50HighMs` are the 90% interval of that median. Put the `n` times in order. Let
`B` be binomial with `n` and ½. Then `k` is the largest rank for which `P(B ≤ k − 1) ≤ 0.05`.
The interval goes from the `k`-th time to the `(n + 1 − k)`-th time, and it holds the median of
the system with a probability of 90% or more. For 4 requests or fewer, no rank meets the
condition. A writer writes the two keys together, or neither of them.

The three keys describe the requests behind `latencyP50Ms`. **A writer that changes
`latencyP50Ms` MUST remove `requestCount`, `latencyP50LowMs` and `latencyP50HighMs`**, because
they then do not describe it. When the p50 of a reader is inside the interval, its difference
from `latencyP50Ms` is not evidence of an error.

### 5.4 `edges`

Keyed by edge id. Each value:

| Key              | Type                                                 | Req | Since |
| ---------------- | ---------------------------------------------------- | --- | ----- |
| `from`           | `{ nodeId: string, port?: string }`                  | ✓   | @1    |
| `to`             | `{ nodeId: string, port?: string }`                  | ✓   | @1    |
| `mode`           | `sync` \| `async`                                    | ✓   | @1    |
| `awaited`        | boolean                                              |     | @1    |
| `carries`        | array of request class ids                           |     | @1    |
| `fanout`         | number for each request class, §5.8                  | ✓   | @1    |
| `trafficShare`   | number for each request class, §5.8                  |     | @1    |
| `networkMs`      | number ≥ 0                                           |     | @1    |
| `timeoutMs`      | number for each request class, §5.8                  |     | @1    |
| `retry`          | retry policy for each request class, §5.8 / §5.9     |     | @1    |
| `circuitBreaker` | mapping, §5.10                                       |     | @1    |
| `fallback`       | `none` \| `stale-cache` \| `default-value` \| `fail` |     | @1    |
| `label`          | string                                               |     | @1    |
| `notes`          | string                                               |     | @1    |
| `provenance`     | mapping, §5.5                                        |     | @1    |

`from.nodeId` and `to.nodeId` name node ids. An edge that names a node that does not exist
parses, and it is an integrity problem, not a parse failure. A plain text merge can make
exactly this case, and only a checker can find it.

`carries` omitted means every request class. `trafficShare` absent means 1, not an even
split.

`fail` makes the caller fail the request, with no wait for the final attempt.
The word "shed" names only what a node does above its shed threshold.

`networkMs` is what crossing the link costs a caller before the far end has done anything,
and it is **the one numeric field on an edge that is not per request class**. That is a claim
rather than an omission: propagation delay is a property of the link, and reads and writes
to the same replica in the same region pay the same round trip. Absent means zero, which is
the honest default for one rack and is the absence of a claim rather than a claim that the
network is free.

It is inside the `timeoutMs` budget, not added to it — a caller's timer starts when it
sends, so a `timeoutMs` at or below `networkMs` is a call that can never succeed. A `timeoutMs`
of 0 or less is no timeout, the same as an absent one: the caller waits forever.

### 5.5 `provenance`

Keyed by the name of the field that it describes. Each value is
`{ source: measured | derived | assumed }`.

| Source     | Meaning                                                                    | Since |
| ---------- | -------------------------------------------------------------------------- | ----- |
| `measured` | Somebody observed the value from outside.                                  | @1    |
| `derived`  | A tool computed the value from an observation.                             | @1    |
| `assumed`  | An import chose the value, because its input does not state one (ADR-040). | @1    |

A key names a setting in `params`, or one of these fields: `componentId` and `replicas` on a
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
| `childIds` | array of node or group ids | ✓   | @1    |
| `parentId` | string                     |     | @1    |
| `owners`   | array of strings           |     | @1    |

`tags` and `childIds` keep their authored order (§4.3). `tags` is an open set. The suggested
values are `deployment`, `trust-zone`, `external` and `logical`, and a reader MUST accept any string.

The tag `deployment` marks nodes that deploy, and fail, as one unit. The tag `trust-zone` marks
nodes that share a trust and network boundary. The tag `external` marks a service that the design
calls and does not run. The tag `logical` marks a grouping with no boundary.

**`owners` names the teams that own the group**, as it does on a node (§5.3). A node that has
no `owners` of its own takes the `owners` of the NEAREST enclosing group that names some. No
reader gives the tag `ownership` a meaning.

### 5.7 The design fixes no registry version

A design file MUST NOT declare which registry or engine version it was written against.

A design is sparse, so it needs a registry to be interpretable — but the version that
matters is **the reader's**, fixed where every other tool version is fixed: the workflow
file. A pinned release of `kzkt` makes `kzkt check` reproducible. A design fixing its own registry would mean
designs going stale in place, and every file in the repository needing an edit to adopt an
improved default — which is what invariant 3 exists to prevent.

### 5.8 Values for each request class

A value that can change from one request class to another is the bare value, or a mapping:

```yaml
fanout: 1 # the same for each request class
fanout: # one value for each request class
  byRequestClass:
    read: 1
    write: 150
  default: 1 # optional; for each request class that the mapping does not name
```

A writer MAY write the bare form when the value is the same for each request class, and MAY keep
the mapping. A file keeps the form that its user chose. A reader MUST accept both forms.

`rateLimitRps` (§5.3) is the exception: a writer MUST keep its mapping as a mapping, also when
the values are the same. A bare limit is one limit that all of the traffic of the node shares. A
mapping gives each request class a limit of its own.

Request class ids are an open set, and `workload` declares them (§7.1). A `byRequestClass` key
that names a request class that no workload declares parses. The solve reports it as
`solve.unknown-request-class`, on the board and in `kzkt check`. The same is true for a
`carries` entry.

### 5.9 `retry`

The value of `retry` for one request class is:

| Key           | Type                               | Req |
| ------------- | ---------------------------------- | --- |
| `attempts`    | number                             | ✓   |
| `backoff`     | `none` \| `fixed` \| `exponential` |     |
| `jitter`      | boolean                            |     |
| `budgetShare` | number — share of the base load    |     |

### 5.10 `circuitBreaker`

| Key                  | Type            | Req |
| -------------------- | --------------- | --- |
| `errorRateThreshold` | number, a share |     |
| `openMs`             | number          |     |
| `halfOpenProbes`     | number          |     |
| `openShare`          | number, 0 to 1  |     |

Each key is optional. So the inspector can add a breaker with its open share only. A user who
states that share states no timing.

`openShare` is the only one of the four the solver reads. The other three describe
timing, and a closed-form steady state with no clock (invariant 1) cannot answer a question
about a moment. They are carried because they are true of the system being described.

The rule `circuit-breaker.would-be-tripping` reads `errorRateThreshold`. It fires where that
share of the calls time out, and at 20% where the key is absent (ADR-058).

### 5.11 `ignore`

The rules that the team of this design switches off. Each entry is a rule id, for the whole design,
or a mapping for one node or one edge:

```yaml
ignore:
  - cache.is-the-store
  - rule: call.without-timeout
    at: api-catalogue
  - rule: scale.little-capacity-left
    at: orders
```

| Key    | Type                      | Req | Since |
| ------ | ------------------------- | --- | ----- |
| `rule` | string, a rule id         | ✓   | @2    |
| `at`   | string, a node or edge id |     | @2    |

An entry that is a string is the rule for the whole design. A reader MUST refuse a file with an
entry that is neither a string nor a mapping with a `rule`, and it MUST NOT read an entry with `at`
as one for the whole design.

A mapping with a key besides `rule` and `at` switches nothing off: a misspelled `at` would otherwise
make a place the whole design. A reader reports the entry with its line, and a writer does not keep
it, as for each key that §4.6 drops.

A reader MUST NOT refuse a file for an entry that names a rule it does not have, a rule that cannot
be switched off, or an `at` that no node and no edge has. It reports each one, keeps the entry, and
reads the rest. An entry with no `at` takes the place of the entries of its rule that have one.

A node and an edge can have the same id, and an entry at that id is for both. A tool that removes one
of them MUST keep the entry. A tool that moves an edge to another node SHOULD remove its entries,
because it is another connection then.

A writer MUST emit the entries in ascending order of `rule` and then `at`, with no entry twice, an
entry for the whole design as a string, and no `ignore` key for an empty list.

`ignore` is part of the design, so a change to it is a change to the design. No figure reads it
(invariant 10 holds for it as for text).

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

| Key         | Type                    | Req | Meaning                                  |
| ----------- | ----------------------- | --- | ---------------------------------------- |
| `from`      | `{ side, slot }`, below |     | Which side of the source the edge leaves |
| `to`        | `{ side, slot }`, below |     | Which side of the target it arrives at   |
| `waypoints` | sequence of `{ x, y }`  |     | Points the drawn path MUST pass through  |

`side` is one of `top`, `right`, `bottom`, `left`.

**`slot` names WHICH port on that side**, as a non-negative integer, counted in reading
order — top to bottom on `left` and `right`, left to right on `top` and `bottom`. Reading order
keeps the projection of the board out of the file, and the board converts the count in one place. It
is OPTIONAL, and absent means the generator chooses, which is what almost every edge has.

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

**`slot` is a key that a droppable sidecar gained**, as `routes` itself is one. §4.6 records
the reasoning: a droppable sidecar that gains a key is not a semantic change, so the version
does not bump. A reader that does not know `slot` parses `{ side, slot }` as `{ side }`. It
keeps the pin it understands and loses the one it does not, which is the right degradation.
§4.6 says that such a reader SHOULD report the dropped key.

**Its own key rather than entries under `layout`.** `layout` means "where a node is" and is
keyed by node id; both id spaces come from one generator and nothing enforces that they
never collide. One record meaning two things is a bug that only appears once.

**Every part is optional, and absent means generated.** No `from` and the side is chosen
from where the other node sits; no `waypoints` and the path is computed. A route MAY therefore be
an empty mapping, though a writer SHOULD omit the entry instead.

**A writer MUST round `waypoints` coordinates to integers**, for the reason `layout` rounds its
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

**`waypoints` survive a move.** An editor SHOULD keep the `waypoints` of an edge when one endpoint moves.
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

| Key              | Type               | Req | Since |
| ---------------- | ------------------ | --- | ----- |
| `rps`            | number             | ✓   | @1    |
| `requestClasses` | id-keyed map, §7.1 | ✓   | @1    |
| `profiles`       | id-keyed map, §7.2 |     | @1    |
| `provenance`     | mapping, §5.5      |     | @1    |

`provenance` says what `rps` rests on. A manifest states no rate, so an import from manifests
writes `assumed`. An import from traces counts the requests, so it writes `measured`. An
engine MUST NOT read the mapping.

`rps` is the headline figure that a user sees. The traffic factor scales each request class
that states a `share`. It does not change a request class that states `rps`.

### 7.1 `requestClasses`

Keyed by request class id. `edges[].carries` and each `byRequestClass` mapping in the design
refer to these ids.

| Key            | Type                                     | Req | Since |
| -------------- | ---------------------------------------- | --- | ----- |
| `label`        | string                                   | ✓   | @1    |
| `entryNodeId`  | node id where this request class enters  | ✓   | @1    |
| `traffic`      | `{ share: number }` or `{ rps: number }` | ✓   | @1    |
| `kind`         | `read` \| `write`                        |     | @1    |
| `payloadBytes` | number                                   |     | @1    |
| `color`        | string                                   |     | @1    |

`entryNodeId` is any node. It is not always a front door: batch and analytics traffic
enters at a worker or a scheduler. `kind` absent means `read`. To require `kind` makes files
invalid, to state what they already mean.

### 7.2 `profiles`

Keyed by profile id. Named presets a reader may offer.

| Key              | Type                                                | Req |
| ---------------- | --------------------------------------------------- | --- |
| `label`          | string                                              | ✓   |
| `rps`            | number                                              | ✓   |
| `requestClasses` | id-keyed map of partial request classes, overriding |     |

The entries of a profile's `requestClasses` are **partial**. Each key of §7.1 is optional,
and the keys that are present override that request class for this profile. The request
class id is the key, so an override always names what it overrides. A writer that gets an
override with no request class to attach it to MUST refuse it. It MUST NOT drop it or invent
a request class.

---

## 8. Versioning

### 8.1 The four rules

0. **The schema bumps for every addition, and unknown keys are dropped** (§4.6).
   Migrations are therefore routine and mostly trivial, rather than rare and dramatic.
1. **A known older version migrates.** Migrations are a chain of pure functions shipped in
   the reader, and they never disappear. A reader that supports `@3` supports `@1` and `@2`
   forever. The rule is for the versions of one line. §8.3 says what happens to the line
   before `kzkt/design@1`.
2. **An unknown newer version fails by name**, and MUST NOT reach schema validation:

   > `infra/checkout/write-path.design.yaml` is `kzkt/design@2`; this build understands up to
   > `kzkt/design@1`. Upgrade `kzkt`.

   A mysterious validation failure on an unrecognised field is the failure mode this
   designs out, because the user will be someone whose colleague upgraded first.

3. **A migration is never silent.** A reader that migrated a document MUST report that it
   did, and from which version, so an app can offer to write it back rather than doing so
   behind the user.

### 8.2 A document declares the lowest version that can read it

The version in `schema` is a property of the **content**, not of the writer.

A writer MUST emit the lowest version able to express what the document actually contains.
`packages/kzkt/src/design/format/document.ts` implements this.
The hosted app, always latest, writing `kzkt/design@3` into a repository whose CI is fixed
to `kzkt@1` would make our release their outage, on a file our own app produced. So it
does not.

A field that a later version adds does not touch a design that does not use it. That design
keeps the version that it had, and a fixed `kzkt@1` reads it correctly, forever. A build
refuses exactly the documents that genuinely use something it cannot understand.

Two consequences:

- **Every field records the version that introduced it** — the `Since` column in §5, §6 and
  §7. That table is load-bearing: a field whose introducing version is wrong produces
  documents older builds cannot read, or, worse, ones they read wrongly.
- **A declared version can go down**, when someone removes the last use of a newer feature.
  This reads oddly in a diff and is correct.

Each later version adds one clause, and the clause is the same sentence as the `Since` entry of
the field. A writer tests the clauses HIGHEST first. It does not ask a document that needs `@3`
whether the document also needs `@2`. The one clause today: a document with `ignore` is `@2`.

A reader of `@2` also reads `ignore` in a file that declares `@1`, where a person wrote it by hand,
and a writer then declares `@2`. A reader from before `@2` drops the key from such a file, as an
unknown key (§4.6), and its writer does not keep it.

### 8.3 One line of versions, from `kzkt/design@1`

A design is one file, so it has one `schema` line and one chain of versions. The line of
versions starts at `kzkt/design@1`.

The line before it ran from `sdc/design@1` to `sdc/design@7`, and its `schema` line starts
`sdc/`. The prefix changed one time, and the version number started again at 1.

A reader reads `kzkt/design@1` directly. A reader MUST refuse a file whose `schema` line starts
`sdc/`, and it MUST refuse it before it reads the kind or the version. The refusal is:

> this file is from before kzkt/design@1, which this build cannot read

For a time, a build of the `kzkt/` line also read `sdc/design@2` to `sdc/design@7` and
converted them. This build does not. §8.5 records what that conversion changed, so that a person
can convert an old file by hand.

**A build from before `kzkt/design@1` does not see a `kzkt/` file.** Its discovery (§2)
skips the file in silence. So `kzkt check` from a build at 0.2.0 or older finds no design and
passes. A direct parse of the file fails with "`kzkt/design@1` is not a schema identifier". A
build that refuses an empty run reports an error instead. The product owner took this
exception when the format had no users outside this project.

### 8.4 A migrated document loses its source positions, and says so

A reader SHOULD retain a source position — line and column — for every value it parses, so
that an issue can point at `write-path.design.yaml:47` rather than at the file.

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

A formatter that migrates a file and writes it back MUST record it in `meta`
(§5.2):

```yaml
meta:
  writtenBy: kzkt@1.4.0
  migratedFrom: kzkt/design@2
```

`kzkt fmt` stamps `writtenBy` and `migratedFrom`. The app's save does not, because §5.2
calls a load, an edit and a save a fresh write. The example shows a future case: the step from `@1` to
`@2` moves nothing, so no build records a migration yet, and the old `sdc/` line is refused (§8.3).

**A step that writes a value that the file did not state MUST name that value in its
report.** The conversion from `sdc/` was the first such step (§8.5). The tag `ownership` said
that a group was a team, and it did not say which team. The report named each group that the
step filled, so that the user could correct the owner.

### 8.5 What the conversion from `sdc/` changed

This build does not convert a file of the old line (§8.3). This section is the record of the
conversion that the earlier builds of the `kzkt/` line did. To convert a file by hand, do these
three things, in this order:

1. For a file at `sdc/design@3` or lower, rename the param key `serviceTimeMs` to
   `serviceTimeP50Ms`, in `params` and in `provenance`.
2. Rename the keys and the values in the tables below. The meaning of each value does
   not change.
3. Move the group tag `ownership` into `owners`.

Then declare the result as `kzkt/design@1`.

| Where                                          | `sdc/design@2` to `@7`  | `kzkt/design@1`                       |
| ---------------------------------------------- | ----------------------- | ------------------------------------- |
| `nodes.<id>`, and its `provenance`             | `component`             | `componentId`                         |
| `nodes.<id>.params`, and its `provenance`      | `rpsPerReplica`         | `replicaCapacityRps`                  |
| `nodes.<id>.params`, and its `provenance`      | `queueDepth`            | `queueCapacity`                       |
| `nodes.<id>.params`, and its `provenance`      | `shardCount`            | `shards`                              |
| `nodes.<id>.observed`                          | `p50Ms`                 | `latencyP50Ms`                        |
| `nodes.<id>.observed`                          | `p50LowMs`, `p50HighMs` | `latencyP50LowMs`, `latencyP50HighMs` |
| `nodes.<id>.observed`                          | `p99Ms`                 | `latencyP99Ms`                        |
| `nodes.<id>.observed`                          | `requests`              | `requestCount`                        |
| `edges.<id>.from`, `edges.<id>.to`             | `node`                  | `nodeId`                              |
| `edges.<id>`                                   | `share`                 | `trafficShare`                        |
| `fanout`, `trafficShare`, `timeoutMs`, `retry` | `bySegment`             | `byRequestClass`                      |
| `edges.<id>.retry`                             | `budget`                | `budgetShare`                         |
| `edges.<id>.circuitBreaker`                    | `errorThreshold`        | `errorRateThreshold`                  |
| `edges.<id>.circuitBreaker`                    | `openFraction`          | `openShare`                           |
| `edges.<id>.fallback`, a value                 | `stale_cache`           | `stale-cache`                         |
| `edges.<id>.fallback`, a value                 | `default_value`         | `default-value`                       |
| `edges.<id>.fallback`, a value                 | `shed`                  | `fail`                                |
| `groups.<id>`                                  | `children`              | `childIds`                            |
| `groups.<id>`                                  | `parent`                | `parentId`                            |
| `groups.<id>.tags`, a value                    | `trust_zone`            | `trust-zone`                          |
| `groups.<id>.tags`, a value                    | `ownership`             | moved into `owners`                   |
| `workload`, and each profile                   | `segments`              | `requestClasses`                      |
| each request class, and each override          | `source`                | `entryNodeId`                         |
| each request class, and each override          | `rate`                  | `traffic`                             |
| `routes.<id>`                                  | `via`                   | `waypoints`                           |
| `params.strategy` of a `storage.nosql` node    | `round_robin`           | `round-robin`                         |

Map each component id to the name of its file:

| `sdc/design@2` to `@7` | `kzkt/design@1`   |
| ---------------------- | ----------------- |
| `net.api_gateway`      | `api-gateway`     |
| `compute.app_server`   | `app-server`      |
| `cache.redis`          | `cache`           |
| `cache.cdn`            | `cdn`             |
| `traffic.client`       | `client`          |
| `storage.archive`      | `cold-storage`    |
| `stream.log`           | `event-stream`    |
| `storage.keyvalue`     | `keyvalue-store`  |
| `net.load_balancer`    | `load-balancer`   |
| `storage.nosql`        | `nosql-store`     |
| `storage.object`       | `object-store`    |
| `stream.topic`         | `pubsub-topic`    |
| `queue.broker`         | `queue`           |
| `compute.realtime`     | `realtime-server` |
| `storage.search`       | `search-index`    |
| `net.sidecar`          | `sidecar`         |
| `storage.sql`          | `sql-store`       |
| `storage.vector`       | `vector-store`    |
| `compute.worker`       | `worker`          |

A component id that is not in the table does not change. It stays an integrity problem.

**The tag `ownership` moves into `owners`.** Each group that has the tag loses the tag and
gets `owners: [<its label, trimmed>]`, or `[<its id>]` when the label is blank. For each group
that it filled, the conversion gave one note:

> Group "Payments" (g1) had the tag `ownership`. Its owners are now "Payments". Change them
> in the inspector if that is not the team.

A group of the old line that states `owners` loses it, because the old line does not know the
key (§4.6). The tag then decides alone.

**The old key wins.** A file of the old line that already holds a key of `kzkt/design@1`
loses that key, because the old line did not define it (§4.6). The conversion drops it before
it renames the old key.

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
- That `componentId` names something the registry has.
- That `byRequestClass` keys name request classes that the workload declares.
- That a `carries` entry names a declared request class.
- That every node has a layout entry, or that a file has a `layout` key at all.
- That key order, comments, or the absence of dropped unknown keys survive a write.

---

## 11. The compatibility promise

- A file valid at any version of the kzkt design line will be readable by every future
  build, forever, through the migration chain. **The promise begins at `kzkt/design@1`.** It does not reach the
  `sdc/` line before it (§8.3).
- A field, once shipped in a released version, is never repurposed. It may be deprecated
  and ignored; its meaning does not change.
- Removing a field is a migration, and the migration is shipped before the removal.
- The `Since` table is append-only.
- This document changes only by adding a version. A rule stated here for `kzkt/design@1`
  describes `kzkt/design@1` for as long as it exists.

---

## 12. Decisions this document makes

Everything above except these follows from `docs/roadmaps/19-the-file-format.md`. These are calls the spec
had to make to be implementable, and are the ones to argue with:

1. **Key order is UTF-16 code-unit order, not locale collation** (§4.4).
   `toCanonicalDesignForm` uses `localeCompare` to order the arrays of elements that have an
   id, and it orders object keys in code-unit order, as the file does. `localeCompare` is
   locale-sensitive and therefore cannot be the file rule if two implementations are to agree.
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
