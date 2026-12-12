# Changes to kzkt

What each version changes, for a team that gates on `kzkt check`. A version that changes what a
rule fires on says so here, because a build can go red with no change to the design.

## 0.3.0 (not released yet)

### The format restarts at `kzkt/design@1`

- **A build at 0.2.0 does not discover a `kzkt/design@1` file.** It skips the file in silence,
  so `kzkt check` finds no design. Move the version of kzkt in CI before a `kzkt/design@1`
  file reaches the repository. FORMAT §8.3 has the detail.
- **This build converts an `sdc/design@2`–`@7` file on read.** `kzkt fmt` writes the result
  back as `kzkt/design@1`, with `meta.writtenBy` and `meta.migratedFrom`. It reports each file
  that it rewrote and each file that it refused, and it exits with 1 when it refused one.
- **A converted file counts as migrated.** `kzkt check` annotates it at file level, and its
  findings have no line numbers.
- **Keys and values have new names.** For example, `component` is `componentId`, `segments` is
  `requestClasses`, and the component id `compute.app_server` is `app-server`. FORMAT §8.5
  lists each change.
- **The group tag `ownership` is now `owners` on the group.** Each group that had the tag
  loses it, and gets `owners` with its label, or with its id when the label is blank. A note
  names each group that the conversion filled, so that you can change the owner in the
  inspector. The rule `ownership.crosses-into-datastore` reads `owners` and no longer reads the
  tag.
- **A build still refuses `sdc/design@1`.** It was three files. The refusal says to move the
  layout and the workload into one file, and to declare `sdc/design@2`.
- **A circuit breaker can leave out `errorRateThreshold` and `openMs`.** The solver reads
  `openShare` and no other key of the breaker, so a solve is the same with or without the two.
- **`observed` on a node.** It holds `rps`, `latencyP50Ms` and `latencyP99Ms`: what production
  shows at the node. The solver does not read it, so a solve is the same with it and with no
  `observed`.
- **The count and the interval of an observed median.** `requestCount` is how many requests
  gave `latencyP50Ms`. `latencyP50LowMs` and `latencyP50HighMs` are the 90% interval of that
  median. A writer that changes `latencyP50Ms` removes the three.
- **`assumed` as a source in `provenance`.** An import chose the value, because its input does
  not state one. The two other sources are `measured` and `derived`.
- **`provenance` in `workload`.** It says what the rate rests on.

### Rules

- **The rule `solve.retry-storm` is now `retry.storm`.** The `solve.` prefix marks the findings
  of the solver, and this finding comes from a rule. A rule id can no longer start with `solve.`.
- **A `kzkt.config.yaml` that ignores `solve.retry-storm` stops with an error.** Change the entry
  to `retry.storm`.

### The text for people

- **Each command keeps its text in 80 columns.** `kzkt check` puts the place of a finding on one
  line and its message under it.
- **On a terminal, each command uses the colours of the board.** A severity and a status have
  colour. A pipe, a file and `NO_COLOR` give plain text, and so do `--format sarif`,
  `--format github` and `--format markdown`.

### `kzkt solve`

- **A new command prints the figures of each design**, at the workload that the design
  declares. For each node, it gives the status, usage, rps served, p99 and error rate. It
  also gives the totals of the system, p50 included.
- **A solve that did not settle says so before the first figure.** For each node, it gives the rps that it served in the
  last round, which shows where the load grows. Each other figure is a dash.
- **A line under the table names each node with a number setting that is not a registry
  default.** It counts each source: measured, stated, derived or assumed. A default is the figure
  of the registry for a generic component.
- **The text is for people, and its layout can change between versions.** A program reads
  `kzkt check --format sarif`. There is no `--json`.
- **The system figures come first, and the nodes follow in the order that traffic meets them.**
  Each node has a usage bar, as on the board. A node that turned traffic away also gives the rps
  that came to it.
- **Each line fits in 80 columns.** The table shortens a long label to fit.
- **On a terminal, the status has the colours of the board.** A pipe, a file and `NO_COLOR` give
  plain text.
- It exits 0 for each design that reads. It has no verdict: `kzkt check` is the gate.

### `kzkt explain`

- **A new command says what a finding means**, with the paragraphs that the board shows. It
  explains a rule or a finding of the solver. With no id, it lists each id with its severity
  and title, in the order of the ids.
- It also says when the board offers a fix, and which findings silence a rule.

### `kzkt diff`

- **`kzkt diff` is a new command.** It says what a change did to each design, for example how p99, the error
  rate and the rps served moved, and which node changed status. It takes a directory that holds the
  base version of the tree, not a git ref, so it needs no git. It never fails a build: `kzkt check`
  is the command with a verdict.
- **A change that moves a node and no system figure now names the node.** The line said the path and stopped when no
  system figure moved, for example when a worker that reads a queue saturates. It now names
  each node whose status moved, as `mailer healthy → saturated`, or whose error rate moved.
  It also gives availability when the error rate did not move.
- **A file that does not hold together gives the count of its other problems**, as
  `kzkt check` does: `(and 1 more)`.

### Rules that count now

The three rules below were new in 0.2.0, which reported them and did not fail on them. From
0.3.0, they count under `failOn`. Each one is a warning, so a build with `failOn: warn` can go
red with no change to the design.

- `queue.no-consumer`
- `scale.autoscaler-at-ceiling`
- `traffic.shares-over-100`

No rule is new in 0.3.0, and no rule fires on more or on less.

### The solve

- **`NodeState.latencyP50Ms` is new.** It is the median of the request type that sets
  `latencyMs`. No number moves.

### The commands

- **Four new commands:** `setComponent`, `setProvenance`, `unsetProvenance` and `setObserved`.
- **A command that writes a value removes the `provenance` entry of that field.** A figure that
  a user typed is not `measured` and not `assumed`. `setProvenance` writes an entry after the
  value.

### The manifest import

- **An env value names a Service only in the position of a host.** A name inside a different
  word made an edge before.
- **A broker gets its direction.** A workload that names a broker publishes to it. A workload
  that no workload calls consumes from it. Each such edge is asynchronous, and both of its
  ends have the source `assumed`.
- **An unknown image is an App Server, with the source `assumed`.** `valkey`, `keydb` and
  `dragonfly` are a Cache.
- **The client has one edge.** It goes to the workload that an Ingress names. With no Ingress,
  a Service of type `LoadBalancer` or `NodePort` names it. With neither, the import takes the
  workload with no caller that reaches the most workloads, and marks that end as `assumed`.
- **The result holds a workload.** Its rate is the highest at which each node keeps up, with
  the source `assumed`. A manifest states no rate.

### The trace import

- **A message is asynchronous, in the direction of the message.** A producer span gives an edge
  to its destination, and a consumer span gives an edge from it.
- **Service time comes from request work only.** A span that waits for a message does not
  count, and a stream does not count. `untimed` in the result names each service and each span
  that gave no service time, with the reason.
- **A service time takes one sample for each request.** The sample is the entry span less the
  time that the calls of the request cover. Before, each span gave a sample, less the sum of its
  calls. So a request with an internal span gave two samples, and two calls in parallel took
  their time off twice.
- **Each figure has three significant digits.**
- **The result holds a workload.** Its rate is the requests that enter the entry service,
  divided by the time that the spans cover. Its source is `measured`.
- **Each service and each store gets `observed`.** It is the rate and the latency that the
  spans show at the node, with the count of requests behind the median. From 5 requests, it
  also holds the 90% interval of the median.
- **A call that a service starts with no request above it is not a request into the
  service.** The fanout of an edge divides by the requests only.

### The result of an import

- **`skipped` holds a name and a reason for each entry.** It held a name only.
- **`untimed`, `workload` and `measuredRate` are new.**

## 0.2.0

### Rules that fire on less

- **A rule reads only the request types that reach an edge.** Six clauses ask about request
  types: `carries`, `carriesKind`, `fanout`, `hasRetry`, `hasTimeout` and `timeoutHeadroomMs`.
  They read only the types that reach the edge now, and one type must meet all of them. So
  `cache.on-write-path` no longer fires on an edge that no write reaches. The walk reads no
  rate, so the answer is the same at each position of the traffic slider.
- **`network.cross-zone-sync-call` stops when the hop has a price.** An edge that declares
  `networkMs` answers the finding. A price of 0 counts.
- **A nested group counts as membership.** A node in a subnet group inside a trust zone is in
  the trust zone. The nearest group with the tag wins.
- **`async.silent-loss` does not fire on an edge out of a queue or a stream.** The buffer
  keeps the work that its consumer cannot take, and `queue.consumer-cannot-keep-up` names
  that case.

### Rules that fire on more

The two rules below already block, so their changes count under `failOn` in 0.2.0.

- **`retry.without-timeout` fires when one request type retries with no timeout.** Before
  0.2.0, a timeout on any type silenced it, a type that never reached the edge included.
- **`sync.no-timeout-into-saturated` fires when one request type has no timeout.** Before
  0.2.0, a timeout on any type silenced it.

### New rules, reported and not blocking in 0.2.0

These three rules report their findings in 0.2.0 and do not fail `kzkt check`. From the next
version, they count under `failOn`. Each one is a warning.

- `queue.no-consumer`: work arrives at a queue or a stream, and nothing reads it.
- `scale.autoscaler-at-ceiling`: a fleet that grows with load is at its ceiling, and it still
  saturates.
- `traffic.shares-over-100`: the shares that a node's edges declare for one request type add
  up to more than 100%.

### The solve

- **`system.bySegment` gives the p50 and the p99 of each request type**, at the entry nodes
  where the type enters. The headline pair takes each maximum on its own, so its p50 and its
  p99 can come from two types. No number moves.

### The traffic sweep

- **`breakingPointsAlongLadder` searches to the step of the traffic slider.** It solves the
  nine rungs, then each step of `TRAFFIC_STEP` (0.25) between a rung where a node gives way
  and the rung below it. A breaking point is a traffic level that the sweep solved, never an
  interpolation between two.

### What a finding says

- **Each rule and each solve finding has new words.** A title has six words or fewer. A message
  says what is wrong, then what it costs. An explanation has up to four short paragraphs, and a
  line break in `explain` starts a new paragraph. No rule id changed, so an `ignore` list needs
  no edit, and no rule fires on more or on less.

### The rule language

- `introducedIn` on a rule names the version that added it.
- Three node clauses: `receivesTraffic`, `atAutoscaleCeiling` and `declaredOutboundShare`.
- One edge clause: `hasNetworkTime`.
