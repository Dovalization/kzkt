# Changes to kzkt

What each version changes, for a team that gates on `kzkt check`. A version that changes what a
rule fires on says so here, because a build can go red with no change to the design.

## Unreleased

- **A design that is not read is named.** A `*.design.yaml` file that has lost or mistyped its
  `schema:` line was skipped without a word, so `kzkt check` passed over it. Now `check`, `solve`,
  `diff` and `fmt` say that they did not read it, and `diff` no longer says that it was removed.
  In 0.5.0 this is a warning and does not fail a build. From 0.6.0, `kzkt check` can fail for it.
- **A rule that gets stricter reports first.** A new rule, a rule that finds more places and a rule
  at a higher level only report in their first version, and each issue says from which version it can
  block. So an upgrade does not turn a build red for them without a warning first. `kzkt explain`
  says the same about the rule.
- **Six rules that were new in 0.4.0 count from this version.** In 0.4.0 they only reported. Now
  they count as warnings: `call.without-timeout`, `circuit-breaker.open`,
  `datastore.too-small-without-its-cache`, `retry.storm-can-start`, `scale.little-capacity-left` and
  `timeout.close-to-the-response-time`. A build can fail on them only with `failOn: warn`. With the
  default, `failOn: error`, nothing changes. The seventh, `traffic.same-call-twice`, is a note and
  never fails a build.
- **`rules` in `kzkt.config.yaml` makes a rule an error, a warning or a note.** It applies to each
  design of the repository. `kzkt check` counts the issue as the file says, and each format names
  the config file beside an issue that the file changes. A `note` is reported and never fails a
  build. A rule that `ignore` names now has the mark "(ignored in kzkt.config.yaml)" in each format.
- **The last line of `check` says the verdict.** It says that the check passes or fails, and the one
  reason that decided it. The count of issues is by level. A script that reads the old line, such as
  "2 issues" or "Nothing to report.", must change.
- **`kzkt solve` says at what traffic a node first breaks.** For example "Order ledger breaks at
  4.25× the traffic", with the number that the board shows. To find it, `solve` solves each design at
  more traffic levels, so it takes longer: a fraction of a second for most designs, and seconds for a
  design with hundreds of nodes.
- **`kzkt diff` in the terminal shows the table of the pull request comment.** Each design that
  changed has its figures before and after, the cost included, then each node whose status changes, by
  name. Before, the terminal could not show a change of the cost. It no longer prints a signed
  difference such as "p99 +202.4ms". A script that reads the terminal text must change.
- **`kzkt explain` takes a title, or a part of an id.** `kzkt explain retry` lists the issues that
  match, and `kzkt explain "at its limit"` explains the one that does. Before, both exited with 2.
- **Each command has its own help.** `kzkt help check` and `kzkt check --help` say what `check` does
  and list its flags. Before, `--help` printed the help of every command.
- **A mistake says what to type.** A mistyped command, flag or value gets the nearest one. Where
  `check`, `solve` or `diff` finds no design, it says where it looked and which files it reads.
  Exit codes do not change.
- **A retry storm gives both error shares.** `kzkt check` says how many requests fail in the storm and
  how many fail before it starts, and `kzkt solve` says the same on its "Errors" line. Before, only
  the share in the storm showed, with no word that it was one of two. The text of the message changes
  in each format, so also in SARIF. No figure, rule id or exit code changes.
- **The order of the request classes changes nothing.** A saved file lists them by id. So a design
  could name another node after "Waits on" when it was opened again. The solve now reads the classes by
  id in every case. One figure can differ from before: the p50 of a node where two classes have the
  same p99. It shows the p50 of the class whose id comes first. No rule fires differently.
- **"Waits on" names the slower call where two request classes tie.** Two classes can wait on one call
  for the same time, while one of them waits longer on another call. A full thread pool then names that
  other call, and no longer the shared one. In a checkout with a full pool, it says "Order ledger",
  which sheds, where it said "Order records", which is healthy.

## 0.4.0 (2026-12-28)

- **The code says "issue", as the screen does.** For a program that imports the package:
  `collectFindings` is now `collectIssues`, and `SolveResult.findings` is `SolveResult.issues`.
- **Messages say "call" where they said "edge".** The messages and the two texts of the rules about a
  call, and `kzkt explain`, use one word for it. No rule fires differently, and the rule ids stay.
- **A design can switch rules off.** The key `ignore` of a design file names rules, for the whole
  design or at one node or edge (FORMAT §5.11). `kzkt check` still reports what the list names, marked
  "(ignored in the design)", does not fail for it, and counts the places at the end. In SARIF they are
  results at level `note`, marked as suppressed. `kzkt diff` says what a change switches off, and `kzkt solve` leaves out a
  switched-off note of the solver. An entry that names no rule, or a rule that stays on, is said and
  the check goes on. An entry with a key besides `rule` and `at` switches nothing off.
- **A rule that is switched off covers only its own place.** Before, a sharper rule that
  `kzkt.config.yaml` switched off also took the issue of the node that its call reaches. That issue
  is reported now, so a build can go red with no change to the design.
- **`kzkt/design@2` is the version of a file with `ignore`.** A file without the key stays at
  `kzkt/design@1`. 0.3.0 refuses a file at `@2` by name, so upgrade the gate before a design switches
  a rule off. In a file at `@1`, 0.3.0 drops the key, and `kzkt fmt` removes it.
- **A very long service time no longer holds the solve.** A node with millions of servers at work,
  as one mistyped `serviceTimeP99Ms` gives, held `kzkt check` for minutes in a design with a
  retried call. It answers at once now.
- **A thread pool counts a call by the share of the requests that make it.** The change is for a
  call with a `trafficShare` below 1, from a service with a thread pool. Before, such a call held
  a thread in each request above a share of one half, and in almost none below. Now it holds a
  thread for the mean over the requests. So the most that the pool serves falls below a share of
  one half, and it rises above. A build can go red or green with no change to the design, and a
  design with no `trafficShare` on a call keeps its figures.
- **"Too many timeouts for a breaker" reads the threshold of the breaker.** Before, it fired where
  20% of the calls on an edge time out. Now it fires at the `errorRateThreshold` of the breaker on
  that edge, and at 20% where the design states none. A breaker that states 50% loses the warning
  between 20% and 50%, and one that states 10% gets it sooner. A build can go red or green with no
  change to the design. The message no longer gives the line.
- **"Consumer slower than its queue" fires on more consumers.** Before, it fired only where the
  consumer was saturated. Now it also fires where the consumer refuses 1% or more of what the queue
  or stream gives it: a full thread pool, a rate limit, no replicas, or a node that sheds load. A
  build can go red with no change to the design.
- **The figures show a retry storm.** Where the usual changes in traffic are enough to start a retry
  storm that lasts, `kzkt solve` and `kzkt check` now read the figures of the storm. The target of
  the call has the status "Retry storm", and each figure of the system is an estimate. The field
  `retryStorm` of `SolveResult` gives the state, and an edge has `retryStorm` too. A build can go red
  with no change to the design.
- **`retry.storm` fires on more calls.** It also fires where the solve shows the storm, which finds
  storms with 2 attempts that the old test missed. A build can go red with no change to the design.
- **A new rule, `retry.storm-can-start`**, warns on a call where a burst of traffic can start a retry
  storm that lasts after the burst. It does not block in this version.
- **A retry storm that alone fills a node is the one issue there.** In a storm, `capacity.at-limit`
  and five other rules about capacity do not fire on a node that keeps up in the calm state.
  The node is in the "Also failing" line of `retry.storm`. A build that ignores `retry.storm` can go
  green with no change to the design.
- **`kzkt explain` has one list.** The issues that had their own list "from the solver" are in it,
  and it now explains `file.unread-key`, `file.unknown-entry` and `kzkt.unreadable`.
- **`ignore` takes more than the ids of rules.** It also takes the id of an issue of the solver or of
  a note about a file, where that one can be switched off. Before, `kzkt check` stopped with an error.
  "Load never settles", "Figures keep moving", "Synchronous cycle with no timeout", "Traffic that
  enters nowhere" and a file that cannot be read cannot be switched off, and the command says why.
- **A solve that stops at its cap of 64 rounds has new conditions and words.** "Figures close, not
  exact" is a note. It fires where each load, latency and error share of each node moved by 1% or
  less in the last 16 rounds. Otherwise the solve shows the error "Figures keep moving", which was
  "Load swings". It names the figure that moved, the range of the requests served and the cause in
  the design. The rule ids stay, but a build can go red or green with no change to the design.
- **Five issues are notes now.** "Cache used as the only store", "Traffic shares over 100%", "The
  same call, drawn twice" and "Datastore with no shared owner, called directly" ask a question that
  only a person can answer. "Figures close, not exact" asks for no change. None of them is a warning,
  so a build with `--fail-on=warn` passes where only a note is left. The command line prints "note".
- **A new rule, `circuit-breaker.open`**, warns on a call whose breaker is set open for a share of
  the time, and lists the nodes that fail because of it. It does not block in this version.
- **A new rule, `timeout.close-to-the-response-time`**, warns where 1% to 5% of the calls reach their
  timeout and the target is healthy. It does not block in this version. The nodes that fail because
  of such a warning are listed under it, as under an error.
- **A new rule, `node.fails-by-its-own-error-rate`**, is an error on a node whose own error rate is
  1% or more. No built-in default is that high, so only a rate that a person wrote fires it. It
  blocks in this version.
- **A new rule, `call.many-calls-add-up`**, is an error where one request makes so many calls that a
  rare failure of each reaches 1% of requests. It blocks in this version, so a build can go red with
  no change to the design.
- **An error names the nodes that fail because of it.** `kzkt check` prints "Also failing: Shoppers,
  Load balancer" under the error at the cause, and the other formats put it after the message. No
  issue is added or removed.
- **A figure past the break says so.** A node, an edge and the system of `SolveResult` have new
  fields, `isPastBreak` and `isRatePastBreak`. They are present only where the figure is an estimate,
  because a node refuses calls, fails or never settles. No figure changes.
- **`kzkt solve` prints a figure past the break as an estimate.** It rounds the figure in steps
  that add at most 12.5% to its error, and puts `≈` before it: `≈800 ms`, `≈250 ms`, `≈20%`. A
  note under the table says what the mark means. No errors and only errors print as they are.
  `figure-format` exports the same formatting as `formatLatencyOf`, `formatErrorRateOf` and
  `formatRpsOf`, and `compareSolves` now gives the figures before the change.
- **A full node is an error.** A new rule, `capacity.at-limit`, fires on each node of any kind that
  refuses requests and that no sharper rule speaks for, and `capacity.no-replicas` on a node with
  traffic and no replicas. "Full, with no autoscaling", "Autoscaler at its maximum", "Thread pool
  full" and "Store limited by a hot shard" were warnings and are errors. Both new rules block in this
  version, so a build can go red with no change to the design.
- **A new rule, `datastore.writes-fill-every-replica`**, is an error on a full store where no size
  takes its writes: each replica takes each write, and the component has no shards to add. It takes
  the place of the full-node error on that store.
- **A new rule, `datastore.too-small-without-its-cache`** ("Empty cache overloads the database"),
  warns on a store that would be full with one of its caches empty, and does not block in this version. It replaces "Most reads rest on one cache"
  (`cache.single-instance`), which an `ignore` list may still name.
- **"Retries with no timeout" is a warning.** A build with the default `--fail-on=error` no longer
  fails for it.
- **A new rule, `call.without-timeout`**, warns on each call that has no timeout and no retry, where
  the caller holds a thread while it waits. A client is not such a caller. It does not block in this
  version.
- **"Waiting with no timeout on a saturated node" is gone.** The full node has its own error now,
  at the node, and takes over the button that sizes it. An `ignore` list that names the old rule
  is accepted, and the command says that it is no longer a rule.
- **The starters and the template give their calls a timeout**, the value that the fix of the board
  suggests, rounded up. The calls of a client and of "The checkout that retries itself down" have none. A call
  that reaches its timeout fails, so error rates under heavy traffic can be higher than before.
- **Two new rules.** `timeout.shorter-than-the-response-time` is an error where 1 call in 20 or more
  reaches its timeout and the target is healthy. It blocks in this version, so a build can go red
  with no change to the design. `scale.little-capacity-left` warns on a healthy node above 80% of
  its capacity that cannot grow, and does not block in this version.
- **A full thread pool has one rule, `service.thread-pool-full`.** `service.thread-pool-full-utilisation-low` and
  `service.thread-pool-full-near-capacity` are now part of it, and an `ignore` list that names
  either of them keeps its effect. The rule of 0.3.0 that did not block now blocks with
  `--fail-on=warn`.
- **`spof.replicas-share-deployment` is gone.** A node cannot say where each replica runs, so the
  rule stayed after its own repair. An `ignore` list that names it is accepted, and the command says
  that the rule is gone.
- **"Data on one replica" is not reported for an object store or for cold storage.** A provider runs
  them, and one replica there is not one copy.
- **The issue of a wait cycle names the nodes of the cycle**, and not each node that waits on it.
- **A rule yields to another one only where the two are about the same node or edge.** "Retries with
  no timeout" was not reported anywhere in a design with a "Retry storm". It now shows on each edge
  that has no storm. A build that ignores `retry.storm` can go red with no change to the design.
- **"Full, with no autoscaling" is not reported on a node that "Consumer slower than its queue" or
  "Messages lost with no error" is about.** Those two say the same fact with more in it. The number
  of issues can go down. No build changes its colour, because the two are errors.
- **`kzkt check` groups its report by issue.** A rule that fires on several nodes or calls gives one
  block: the level, the title and the rule id, then each place, then the message once. The last line
  counts issues and not places. A note
  on the text of a file comes after the errors and warnings. The `github` and `sarif` formats still
  have one entry for each place, and the exit codes do not change.
- **The command line says "issue" where it said "finding".** `kzkt check` ends with "4 issues", and
  `kzkt explain` says what an issue means. The exit codes, the rule ids and the SARIF output do not
  change. A script that reads the last line of `kzkt check` must read the new word.
- **`kzkt solve` and `kzkt diff` give each node one status, the word that the board shows.** A
  node with 1% errors or more and no limit of its own is "Failing", where it was "Healthy". A node
  on a loop that does not settle is "Never settles", where it was "—". When a solve does not
  settle, only the nodes on the loop and the nodes that wait on it show "—", for utilisation and
  p99, as on the board. The other nodes show their figures. The rules, their issues and the exit
  codes do not change.
- **`kzkt solve` names a status as the board does.** It prints "Thread pool full", "Rate limited" and
  "No traffic" for `queueing`, `limited` and `idle`, and each status with a capital letter.
- **Nine rules have new titles.** The ids do not change, so an `ignore` list keeps its effect, and
  no rule fires on other designs than before.
  - "Fire-and-forget into a full target" is "Messages lost with no error".
  - "Saturated, with no autoscaling" is "Full, with no autoscaling".
  - "One replica holding state" is "Data on one replica".
  - "Consumer cannot keep up" is "Consumer slower than its queue".
  - "Hot shard caps the store" is "Store limited by a hot shard".
  - "Fan-out into a loaded dependency" is "Many calls into a nearly full node".
  - "Autoscaler maxed out, still saturated" is "Autoscaler at its maximum".
  - "Breaker would be open" is "Too many timeouts for a breaker".
  - "Thread pool full, near capacity" and "Thread pool full, utilisation low" are "Thread pool full".
- **The comment of `kzkt diff --format markdown` is a table for each design.** It gives p99,
  errors, served requests and cost before and after, then each node whose status changes, in the
  words and the formats of the board. A bold value got worse. It names a node by its name, not by
  its id. It gives no figure where the solver does not settle, and it shows a cost that changed
  where nothing else did. It was one sentence of differences. `--format human` does not change.
- **`kzkt diff` sees a change of the workload.** Where only the workload of a file changed, such as
  its rate or the shares of its request classes, it said "unchanged" and "Nothing in this pull
  request changes what these designs do". It now compares the two solves, and says that the workload
  changed. Where only the workload profiles changed, it says that it does not compare them. No exit
  code changes.
- **`kzkt check` names a key that has no effect**, such as `timeout` where the key is `timeoutMs`.
  It gives the line, and the nearest name where there is one. It does the same for a request class
  that enters at a node which is not in the design. It is a note, so no build fails for it.
  `kzkt diff` names them too, for the files that the change touched.
- **`kzkt solve` says where a figure comes from in other words.** A figure that an import chose is
  "inferred by the import", and a figure that you set is "set by you". The line read "assumed" and
  "stated" before. The keys in a design file do not change.
- **The command line writes each error to stderr.** It wrote them to stdout before. A script that
  reads an error from stdout must read stderr. The exit codes do not change.
- **`--help`, `-h` and `--version` exit 0 after any command.**
- **`kzkt diff` reads a folder that one of the two trees does not have as a folder with no
  design.** Its designs show as added or removed. It stopped with an error before. A folder that
  neither tree has is still an error.
- **`kzkt check` says how many designs it read**, in the `human` and `github` formats.
- **A GitHub annotation keeps a title that has a comma.** The `github` format now escapes `%`, `:`
  and `,` where GitHub reads them as its own.
- **A new rule, `traffic.same-call-twice`, names two edges that make the same call.** The two
  edges join the same nodes in the same direction, for the same request classes and with the same
  settings, so the target gets the call twice. It is a note.
- **"Retries into a rate limit" blocks in this version.** 0.3.0 reported it and did not fail on it.
  It is a warning, so only a build with `--fail-on=warn` can go red.
- **A thread pool with measured service times can serve more.** The limit of the pool now reads how
  much the measured times vary. The less they vary, the higher the limit, by up to 7.5%. An import
  of traces marks its service times as measured. Other designs do not change, except a pool whose
  p99 is equal to its p50: its served rate no longer falls at some steps as the traffic increases.
- **A node and an edge can hold `notes`.** The key is free text, for example where a figure came
  from. No figure and no rule reads it. A change to it is a change to the design, so a diff shows
  it. A reader from before the key removes it with no warning.
- **No component declares the text param `notes` now.** The text that a node held in
  `params.notes` moves to the node's `notes` when a file is read, and `kzkt fmt` writes it there.
- **The rule `service.blocked-not-busy` is now `service.thread-pool-full`.** Its title is now
  "Thread pool full". An `ignore` list that names the old id keeps its effect, and the command
  says the new id. So does one that names `solve.retry-storm`, the id of `retry.storm` before 0.3.0.
- **An issue has two texts in place of one.** `meaning` and `howToFix` replace `explain`, on a rule
  and on an issue, and `kzkt explain` prints them under "What it means" and "How to fix it". The
  texts of all rules and of the solver's issues are new and shorter. A program that reads
  `explain` must read the two fields.
- **Eleven messages are clearer**, and `ownership.crosses-into-datastore` has a new title. No rule
  fires on something different.
- **A rule states the kind of its `fix`.** `change` is a change that the engine works out and the
  app previews. `ask` names a figure that only you know, and the app takes you to its field.
  `network.cross-zone-sync-call` now asks for `networkMs`. It proposed an async call before.
- **A retried call with the `fail` fallback keeps its wait under a very long timeout.** A timeout
  of 10⁸ ms or more made the wait of such a call read 0, so a latency figure and a rule that reads
  it could be too low. They now read what the call reads with no timeout.
- **An edge in a solve reports the share of its calls that fail.** `EdgeState.errorRate` is that
  share after retries and before the fallback. `errorBreakdown` splits it into refused by the
  breaker, failed at the target and timed out. Each request class has the two fields too. The
  edge also has `derivations`, the working of its rate, amplification, failure share and caller
  wait p99. No figure that a solve gave before changes.
- **`kzkt` reads a design file that starts with a byte-order mark.** It did not see such a file as
  a design, so `check` passed a folder that holds a broken one. A build can go red with no change
  to the design. `kzkt fmt` removes the mark.
- **The command line shows a control character of a file as an escape.** A line of the text
  output, or of an error, does not start with a workflow command of a CI runner: it starts with a
  backslash instead.
- **The comment of `kzkt diff --format markdown` shows text of a file as text.** A node id, a path
  or a reason cannot open an HTML comment or a tag.
- **`kzkt fmt` does not write through a symbolic link that leads out of the folder.** It names the
  file and exits 1 where the file needed a change. It wrote to the file at the other end before. A
  link that stays in the folder works as before, and so do `check` and `fmt --check`.
- **The order of the nodes in a design file changes no figure.** Where two callers waited for the
  threads of one full service, the first in the file got them. `kzkt solve` and the rules now give
  one answer for each order.
- **A loop of calls with no timeout is named where its calls multiply too.** The latency of such a
  design was `null` or a very large number, and the only issue was about the load. It is now the
  wait of one lap, and `kzkt check` reports "Synchronous cycle with no timeout" as an error.
- **"Load never settles" names the store whose copies are full.** It left out the work that a write
  puts on each copy, so it could name a node that was not busy.
- **A `timeoutMs` of 0 or less is no timeout everywhere.** The error rate read it so, and the
  latency read it as a call that takes no time, so a full service could look healthy to its caller.
  The figures are now those of the same call with no timeout. The rules agree: "Retries with no
  timeout" fires on a `timeoutMs` of 0, so `kzkt check` can fail where it passed before.
- **A fleet with a scaler that is declared at 0 replicas is not `down` while it answers.** Its status
  now comes from the replicas that the scaler runs. A rule that asks for a status can change its
  answer for such a node.
- **The wait of a retried call is right where the target takes almost the same time for each
  request.** The search for it could stop before the answer, too high or too low. No design that
  ships with kzkt changes.

## 0.3.0 (2026-12-16)

The first public release. These are the changes since 0.2.0.

The package has one entry point, `kzkt`. It exports `solve`, the rule pipeline, the design format,
the registry, and the versions of the registry and the rules. The modules of the engine are not
part of the package, so a program outside this repository cannot import a path such as
`kzkt/simulation/solver`. The sections below name the module of each change, and a program reads
only the names that `kzkt` exports.

### The format restarts at `kzkt/design@1`

- **A build at 0.2.0 does not discover a `kzkt/design@1` file.** It skips the file in silence,
  so `kzkt check` finds no design. Move the version of kzkt in CI before a `kzkt/design@1`
  file reaches the repository. FORMAT §8.3 has the detail.
- **This build refuses a file whose `schema` line starts `sdc/`.** The refusal is "this file is
  from before kzkt/design@1, which this build cannot read", and `kzkt check` fails on it.
- **A key that appears twice is named.** A design with a repeated key was refused with
  "Map keys must be unique at line 5". The refusal now names the collection and the key, as in
  `nodes.a — the key "replicas" appears twice, at line 5`.
- **A version is a positive integer.** `kzkt/design@0` and `kzkt/design@01` are no schema
  identifier. A parse of such a file says so, and discovery does not claim the file.
  Convert the file by hand: FORMAT §8.5 lists each change.
- **Discovery reads the top-level `schema` key of the first YAML document.** Before, discovery
  skipped a design with a comment after its `schema` line, and it gave no message. Now
  `kzkt check` finds that design. Discovery also ignores a `schema` line in a nested mapping, in
  a block of text or in a later document. So `kzkt check` does not report such a file as a design
  that does not parse.
- **`kzkt fmt` lists the files that it refused.** They are under `Refused:` with the reason of
  each, and `kzkt fmt` exits with 1 when it refused a file.
- **Keys and values have new names.** For example, `component` is `componentId`, `segments` is
  `requestClasses`, and the component id `compute.app_server` is `app-server`. FORMAT §8.5
  lists each change.
- **The group tag `ownership` is now `owners` on the group.** Where a group had the tag, give
  it `owners` with the name of the team. The `owners` of a group must be spelled exactly as the
  `owners` of its nodes are: the rule `ownership.crosses-into-datastore` reads `owners` and no
  longer reads the tag, and it takes two different spellings for two different teams.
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

### Renamed in the solve output

A program reads these names in the result of `solve`. The values are the same, and no figure
moves.

- **How a solve ended is `status`, not `outcome`.** Its values `settled` and `growing` are now
  `converged` and `diverging`. `oscillating` and `unfinished` keep their names. `isSettled` is
  `isConverged`.
- **A node's latency fields name their quantile.** `latencyMs` is `latencyP99Ms`, and
  `latencyBreakdownMs` is `latencyP99BreakdownMs`.
- **The wait on calls in a latency breakdown is `callWaitMs`, not `downstreamMs`.**
- **The queued work of a node is `backlog`, not `queueDepth`.** The registry key `queueDepth` is
  a different thing, and it keeps its name in this version.
- **`occupancy: { inFlight, limit }` is `inFlight: { count, limit }`.**
- **An error breakdown has `nodeErrorRate` and `inheritedErrorRate`**, not `nodeRate` and
  `inheritedRate`.
- **How a figure was made is `derivation` and `ceilingDerivation`**, not `trace` and
  `ceilingTrace`.
- **A divergence over capacity reports `trafficIntensity`, not `utilisation`.** A divergence by
  growth has the kind `growth-per-iteration` and the field `growthPerIteration`, not
  `growth-per-round` and `growthPerRound`.
- **A pool ceiling has the terms `ownWork` and `callWait`, not `meanHold`.** Its equation is
  `ceiling = threads ÷ (ownWork + callWait + poolWait)`. The two terms split the mean holding time
  in the proportion of their own means, so their sum is the old `meanHold`, and the ceiling does
  not change.
- **What a node, an edge or a system reports for each request class is `byRequestClass`**, not
  `bySegment`. The id of a request class in the output, as in `contributors`, is
  `requestClassId`, not `segmentId`. A request class is what a design file calls it already.

### Renamed in the registry and the solver modules

These names are in the registry and solver modules. `kzkt` exports the rules as `RULES` and the
type `Rule`, so a program reads the rule names below. No figure moves, and no rule fires on more
or on less.

- **The function that combines error rates is `combineErrorRates`.** It was `combineFailures`.
- **The registry is built, not loaded.** `loadComponentRegistry`, `loadRuleRegistry` and
  `loadScenarioRegistry` are `buildComponentRegistry`, `buildRuleRegistry` and
  `buildScenarioRegistry`.
- **The functions that read a registry document parse it.** `validateComponent`, `validateRule` and
  `validateScenario` are `parseComponent`, `parseRule` and `parseScenario`.
- **The checks across documents assert.** `checkStarters` is `assertStarterIntegrity`, and
  `checkSupersession` is `assertNoSupersessionCycle`.
- **A rule says `awaited`, as a design file does.** The edge condition `onCallerBudget` is
  `awaited`, and so is the fix field that takes an edge off its caller's wait. The timeout fix key
  `margin` is `marginFactor`, and the fix kind `capacitySearch` is `scaleOutSearch`.
- **`isWaitEligible` is `isAwaited`, and `DesignIndex.waitEligibleEdges` is `awaitedEdges`.**
- **`ResolvedCapacity.ceilingFromConcurrency` is `isRateFromConcurrency`.** It says that the rate of
  a replica comes from its concurrency. A ceiling is only the rate that a thread pool lets through.
- **The state of the last iteration is `LastIteration` and `LastIterationNode`**, not `Settled`
  and `SettledNode`, because it holds that state whatever the status of the solve.
- **`CeilingTerms` names its statistics.** `meanHoldMs` is `holdingTimeMeanMs`, and `poolWaitMs` is
  `poolWaitMeanMs`. The new fields `ownWorkMs` and `callWaitMs` split the holding time.
- **A rate of a request class is `RequestClassRates`, not `SegmentRates`.** `addSegmentRate` is
  `addRequestClassRate`.
- **A map by request class is `...ByRequestClass`, not `...BySegment`.** `mergeBySegment` is
  `mergeByRequestClass`, and `isBySegmentWrapped` is `isByRequestClassWrapped`.
- **The kinds of the request classes of a workload are `toRequestClassKinds` and
  `toActiveRequestClassKinds`**, not `toSegmentKinds` and `toActiveSegmentKinds`.
- **The type of a value that is a request class map is `ByRequestClass`, not `BySegment`.** The
  entry rates of a workload are `toRequestClassEntryRates` and `RequestClassEntryRate`, not
  `toSegmentEntryRates` and `SegmentEntryRate`, and the reach of a request class on a rule is
  `RequestClassReach`, not `SegmentReach`.
- **The ids of request classes are `toRequestClassIds` and `toWriteRequestClassIds`**, and a
  workload gets a request class from `withRequestClassAdded` and `readWriteRequestClassesFrom`.
  The old names were `toSegmentIds`, `toWriteSegmentIds`, `withSegmentAdded` and
  `readWriteSegmentsFrom`. The field `writeSegmentIds` of the design index is
  `writeRequestClassIds`.
- **Two modules name request classes in their file name.** The solver module `by-segment` is
  `by-request-class`, and the design module `segment-commands` is `request-class-commands`.

### Renamed in the scenario modules

These names are in the scenario modules. A program reads the objectives of each scenario in
`SCENARIOS`. No grade changes.

- **An SLO is an objective.** The module `slo` is `scenario/objective`. `Slo`, `SloReading`,
  `gradeSlo` and `gradeSlos` are `Objective`, `ObjectiveReading`, `gradeObjective` and
  `gradeObjectives`. The graded figure of a reading is `value`, not `actual`.
  The key `slo` of a reading is `objective`. `slo` and `slos`, the parameters of the grade
  functions, are `objective` and `objectives`.
- **What the user submits is a submission.** The module `attempt` is `scenario/submission`,
  and its type `Attempt` is `Submission`. Its time is `submittedAtMs`,
  not `submittedAt`, so data with the old key does not parse.
- **A verdict counts.** `toVerdict` is `buildVerdict`, and `AttemptVerdict` is `SubmissionVerdict`.
  Its `ordinal`, `met` and `gradable` are `submissionNumber`, `metCount` and `gradableCount`.
- **An objective on `errorRate` or `availability` is a share, not a percent.** Its unit is `share`,
  and a threshold of 99.9 is now 0.999. The `value` of a reading for these two metrics is a share
  too, as the solver reports them. `Unit` has the new member `share`. A value in `percent` for
  these metrics does not parse.

### Renamed in the design modules

These names are in the design modules and the module `simulation/observed`. No figure moves, and a
design file does not change.

- **A new request class is named `request-class-N`.** The board named it `segment-N`. A design
  that holds `segment-N` ids keeps them, and the next new id is one past the highest of both.
- **A starter design is built.** `createStarterDesign` is `buildStarterDesign`, and
  `buildScenarioSeedDesign` is `buildScenarioStarterDesign`.
- **The two sides of a diff are `before` and `after`.** An entry of `diffDesigns` had `from` and
  `to`, and a matched pair had `previous` and `current`.
- **`NodeName` is `NodeLabelLookup`.** The argument of `toChangeset` that names a node is
  `nodeLabel`.
- **An import names what it skipped with `label`.** A `Skipped` entry had `name`.
- **`parseTraces` is `parseSpans`.**
- **An assumed summary counts `componentCount`, `modeCount` and `directionCount`**, not
  `components`, `modes` and `directions`.
- **The requests behind a measured figure are `requestCount`.** A service time and the timing of
  an import had `samples`. A measured rate had `requests`, and so did a comparison of the kind
  `tooFewRequests` in `kzkt/simulation/observed`.
- **The time that the spans cover is `windowMs`, in milliseconds.** A measured rate had
  `seconds`. `getCoveredSeconds` is `getSpanWindowMs`, and it gives milliseconds, not seconds.
- **The own work of a service in an import is `serviceTimeP50Ms` and `serviceTimeP99Ms`**, not
  `p50Ms` and `p99Ms`. The params of a node use the same names.
- **The service times of an import have new names.** `ObservedServiceTime` is
  `MeasuredServiceTime`, and `buildObservedServiceTimes` is `buildMeasuredServiceTimes`.
  `ObservedNodeTiming` is `NodeServiceTimeComparison`, and the field `observed` of an import
  result is `serviceTimes`. The field `observed` of a node in a design file keeps its name.
- **`TAIL_SAMPLE_FLOOR` is `MIN_TAIL_REQUEST_COUNT`.** Its value does not change.
- **The newest version of a schema chain is `latestSchemaVersion`**, not `latest`.

### Rules

- **The rule `solve.retry-storm` is now `retry.storm`.** The `solve.` prefix marks the findings
  of the solver, and this finding comes from a rule. A rule id can no longer start with `solve.`.
- **A `kzkt.config.yaml` that ignores `solve.retry-storm` stops with an error.** Change the entry
  to `retry.storm`.
- **The rule `datastore.hot-partition` is now `datastore.hot-shard`.** Every report shows the new
  id, and so does `kzkt explain`.
- **The rule `breaker.would-be-tripping` is now `circuit-breaker.would-be-tripping`.** Every report
  shows the new id, and so does `kzkt explain`.
- **The rule `sync.no-timeout-into-saturated` is now `sync.without-timeout-into-saturated`.** Every
  report shows the new id, and so does `kzkt explain`.
- **The title of `sync.without-timeout-into-saturated` is "Waiting with no timeout on a saturated
  node".** It was "Waiting forever on a saturated node". The board gives the caller a wait with a
  limit, so "forever" said more than the figures do. The id and the text do not change.
- **The rule `fanout.into-loaded-dependency` is now `fan-out.into-loaded-dependency`.** Every
  report shows the new id, and so does `kzkt explain`.
- **The rule `scale.autoscaler-at-ceiling` is now `scale.autoscaler-at-max-replicas`.** Every
  report shows the new id, and so does `kzkt explain`. The node clause that the rule reads is
  `atMaxReplicas`, not `atAutoscaleCeiling`. It is a key of the registry, not of a design.
- **The finding `solve.still-settling` is now `solve.still-converging`, and its title is "Solve still
  converging".** A finding of the solver is not a rule, so `ignore` cannot name it, as before.
  A program that reads `--format sarif` reads the new id and title.
- **The finding `solve.segment-source-missing` is now `solve.request-class-source-missing`.** Its
  title and text do not change. It is a finding of the solver too, so `ignore` cannot name it.
- **An `ignore` entry of `kzkt.config.yaml` may name an old id.** An id that a rule had before this
  version is read as the id of that rule, and `kzkt check` writes one line to stderr for each such
  entry. The line says what the id is now. stdout stays a report in every format. An id that no
  rule ever had still stops the command with an error. The renamed ids are `datastore.hot-partition`,
  `breaker.would-be-tripping`, `sync.no-timeout-into-saturated`, `fanout.into-loaded-dependency`
  and `scale.autoscaler-at-ceiling`.
- **`kzkt explain` takes an old rule id too.** It explains the rule under its new id, and it writes
  the same kind of notice to stderr.
- **A proposed timeout is four times the caller wait at 8×.** Each rule solves the design at 8×
  traffic. The proposal is four times the p99 wait of the caller on the edge. The wait holds the
  `networkMs` of the edge. The rules are `sync.without-timeout-into-saturated` and
  `retry.without-timeout`.
- **An async edge that nobody waits on has no caller wait.** Its proposal is four times the sum of
  the p99 latency of the target at 8× and the `networkMs` of the edge.
- **The old proposal failed calls that the design served.** It was two times the declared p99
  service time of the target, plus the `networkMs` of the edge. On `region.split` at 1×, the
  caller waits 133 ms, and the old proposal was 90 ms.
- **The new proposal stops a wait with no end, and it does not lower the p99.** Below 8× the
  timeout does not fire. On the starter designs the proposals run from 97 ms to 3.3 s, and the
  served rate does not change from 1× to 8×. Above 8× a proposal can fail calls.
- **The fix of these two rules solves the design one more time.** One extra solve at 8× serves all
  the edges of a finding. It took 40 ms on the checkout starter and approximately 2.3 s on a
  generated tree of 251 nodes with retries. No solver figure changes.
- **`kzkt explain retry.without-timeout` says what the proposal does.** A tight timeout lowers the
  p99 and raises the error rate. The suggested timeout is well above the time of the call, even at
  8× today's traffic. Up to 8× it never cuts off a call that would succeed. It stops a call from
  waiting forever when the dependency hangs.
- **The value source `downstreamServiceTime` of a rule fix is `callerWait`.** A program that reads
  the rule registry finds `trafficFactor` on it. `marginFactor` multiplies the caller wait, and
  not a declared percentile. `resolveFix` takes `solveAtTraffic` as an optional last argument.
- **A capacity fix on a sharded store adds replicas before it adds shards.** The fixes of
  `datastore.hot-shard`, `circuit-breaker.would-be-tripping` and `retry.storm` now try replicas
  alone first. Past one machine for each shard, each new machine adds a share of a copy of the
  hottest shard. Before, these fixes raised shards with the replicas, or found no fix. A store with
  four shards and a key skew of 0.5 at 20,000 rps now gets five replicas, not six of each. A fix
  raises shards only when replicas alone cannot clear the finding, and writes can cause that.
- **Two rule titles changed.** `realtime.held-connection-sync` is "Held connection that the
  caller waits on", not "Held connection on the latency budget". `spof.single-instance-store` is
  "One replica holding state", not "One instance holding state". The titles reach
  `--format sarif`. No rule id changed, so a `kzkt.config.yaml` needs no change.
- **`kzkt explain service.blocked-not-busy` gives two more repairs.** Make the call asynchronous,
  or move the data nearer to the node. The finding names the caller whose threads all wait on a
  call, and these repairs stop the wait.
- **`service.blocked-not-busy` no longer fires on a node that calls nothing.** A small thread pool
  that the node's own work fills has no call to wait on, so the message was false there.
- **The explanation of 12 rules does not repeat the message of the finding.** `kzkt explain`
  prints the title and the explanation, so each explanation now adds to the message. The rules are
  `cache.on-write-path`, `circuit-breaker.would-be-tripping`, `fan-out.into-loaded-dependency`,
  `network.cross-zone-sync-call`, `network.timeout-inside-the-round-trip`,
  `ownership.crosses-into-datastore`, `queue.consumer-cannot-keep-up`,
  `scale.autoscaler-at-max-replicas`, `scale.fixed-fleet-saturated`,
  `spof.single-instance-store`, `sync.without-timeout-into-saturated` and
  `traffic.shares-over-100`. The messages, the ids and
  the conditions do not change, so no finding changes.

### The text for people

- **Each command keeps its text in 80 columns.** `kzkt check` puts the place of a finding on one
  line and its message under it.
- **On a terminal, each command uses the colours of the board.** A severity and a status have
  colour. A pipe, a file and `NO_COLOR` give plain text, and so do `--format sarif`,
  `--format github` and `--format markdown`.

### The command line

- **A command refuses a flag that it does not declare.** `kzkt check --bogus` exits with 2 and
  names `--bogus`. Before, the command ignored the flag, so a typo such as `--fail-no` ran the
  command with its default. A step of a pipeline that gives a flag to a command that does not
  read it now stops. `check` reads `--format` and `--fail-on`, `diff` reads `--format`, `fmt`
  reads `--check`, and `solve`, `explain` and `version` read no flag.
- **The SARIF output names this repository.** `--format sarif` gives
  `https://github.com/Dovalization/kzkt` as the `informationUri` of the tool. Before, it gave an
  address of another account.

### `kzkt solve`

- **A new command prints the figures of each design**, at the workload that the design
  declares. For each node, it gives the status, utilisation, throughput, p99 and error rate. It
  also gives the totals of the system, p50 included.
- **A solve that did not converge says so before the first figure.** For each node, it gives the
  throughput of the last iteration, which shows where the load grows. Each other figure is a dash.
- **A line under the table names each node with a number setting that is not a registry
  default.** It counts each source: measured, stated, derived or assumed. A default is the figure
  of the registry for a generic component.
- **The text is for people, and its layout can change between versions.** A program reads
  `kzkt check --format sarif`. There is no `--json`.
- **The system figures come first, and the nodes follow in the order that traffic meets them.**
  Each node has a utilisation bar, as on the board. A node that turned traffic away also gives the rps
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
  rate and the throughput moved, and which node changed status. It takes a directory that holds the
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
- `scale.autoscaler-at-max-replicas`
- `traffic.shares-over-100`

No other rule fires on more in 0.3.0. One new finding of the solver counts too:
`solve.unknown-request-class`, in "The solve".

### New rules, reported and not blocking in 0.3.0

These rules report their findings in 0.3.0 and do not fail `kzkt check`. From 0.4.0, they count
under `failOn`. Each is a warning, so a build with `failOn: warn` can go red from 0.4.0 with no
change to the design.

- `service.thread-pool-full-near-capacity`: the thread pool of a node is full at a utilisation
  of 70% or more, and each of its threads waits on a call. `service.blocked-not-busy` stops at
  70%, so the two rules never name one node. Before, no rule named this node. Add replicas
  first, because a replica adds threads and capacity. A timeout does not help.
- `retry.into-rate-limit`: an edge retries into a node that refuses above its stated rate limit.
  Each refused call that the edge retries is one more request against the same limit. Retry a
  429 with backoff and a retry budget, or ask the provider for a higher limit.

### The rule language

- **A new node clause and a new edge clause.**
  - `waitsOnCall` is true of a node whose thread pool is full and names the call that its
    threads wait on. `service.blocked-not-busy` and `service.thread-pool-full-near-capacity`
    read it.
  - `refusedShare` on an edge is the share of its retried calls that the rate limit of its
    target refuses. It counts the request classes that the edge carries, each by its retried
    calls. It is zero where the edge retries nothing, and absent where the target states no
    limit. `retry.into-rate-limit` reads it. The rule fires where the limit refuses some
    retried calls of the edge, so the node can read `limited`, `saturated` or `shedding`. It
    does not fire where the edge retries only request classes that the limit does not refuse.
- **`NodeState.byRequestClass` has `conformingRps`**, what the stated rate limit let in of each
  request class. It is absent where the node states no limit.

### The solve

Fourteen changes move numbers. The product owner signed off each one. The parity test has the
figures for each change.

- **A full thread pool caps what its node serves** (2026-12-07). A node serves at most its threads
  over the mean of its holding time, and the holding time includes the call wait.
- **One fixed point for a retried tree** (2026-12-07). Where a tree with retries has two fixed points,
  the solve takes the one with the root at its pool ceiling and no retry storm.
- **Callers that share a store wait in one queue** (2026-12-07). Each call to a store at its step
  waits the same time, where the first caller took the step before.
- **Correctly rounded `exp`, `log` and `pow`** (2026-12-08). Each engine gives the same bits. The
  largest move is 2 × 10⁻⁹ relative.
- **The solve counts servers from the mean service time** (2026-12-08), not from the median, as
  the event simulation does.
- **A scaler with no fixed point keeps the larger fleet** (2026-12-08). Only a solve that did not
  settle can change.
- **The scaler rule takes one more pass and no more** (2026-12-08). It keeps a floor only where the
  floor settles the solve.
- **The scaler floor reads the last half of the pass** (2026-12-08). A fleet that moved only on the
  way to the step does not set the floor.
- **The ceiling search has no shortcut** (2026-12-08). Each pool takes the search, so a pool cannot
  serve more than its threads let through.
- **A last pass at a full shared node** (2026-12-08). A solve that ends `oscillating` there solves
  once more, and the result is kept only where it settles.
- **A thread pool is a closed network** (2026-12-09). The pool wait counts the wait for a server
  inside the threads, and a node at the limit of its pool shows `queueing`.
- **A refused call holds no thread of its caller** (2026-12-09). A call with one attempt that its
  target refuses returns at once.
- **A step of the scaler of a callee no longer skips its pool search** (2026-12-13). Where the
  scaler of a callee adds a replica inside the search margin, the callee keeps its own search.
  Before, it looked clear. In a band 0.1% wide below the step, a node now reads the pool limit and
  does not serve all its offered rate. The p50 on `ingest.write-path` at 3.85× goes from 298.6 ms
  to 411.3 ms.
- **A tie of two totals keeps the rates of the round** (2026-12-14). A rounding bit no longer
  chooses the mix of request classes at a node that sheds at its capacity. Only the feed fixture
  at 15.7× and 15.85× moves.
- **`NodeState.latencyP50Ms` is new.** It is the median of the request type that sets
  `latencyP99Ms`. No number moves.

The rule findings were compared on 18 designs: the 6 scenarios, 8 design files and 4 generated
trees. A finding is a rule with the node or edge that it names. At the declared traffic and at half
of it, no finding changes. At 2×, 4× and 8× of it, 115 findings go, 10 are new, and 4 solves change
their outcome: 129 changes. Two causes make them:

- **The solver makes 127.** 115 findings go, 8 are new, and 4 solves change their outcome.
  `sync.without-timeout-into-saturated` loses 52 and `scale.fixed-fleet-saturated` loses 35.
- **The new rule makes 2.** Each one is a finding of `service.thread-pool-full-near-capacity`,
  which does not fail `kzkt check` in 0.3.0.

### What a derivation says

Three derivations gave terms that did not give their own result. The text changes and no figure
moves. A test now works the equation of each derivation out from its own terms.

- **The derivation of a skewed store names the capacity that the solve uses.** The capacity is
  `min(replicas × replicaCapacityRps, max(1, replicas ÷ shards) × replicaCapacityRps ÷ hottestShardShare)`.
  Before, the equation divided by `shards × hottestShardShare`. For one replica over four shards
  at a key skew of 0.8, its terms gave 63% beside a result of 18.4%.
- **A node with no capacity has no utilisation derivation.** A client showed a division by `replicas × 0`
  and a result of 0%. The field is now absent for such a node.
- **A ceiling that a shared wait sets gives its own terms.** Two callers can share a full store.
  On `checkout.fan-out` at 7.5× to 8.5× and at 16×, the derivation gave 4,614 and 5,658 rps. The
  ceilings were 4,867 and 6,255. It now gives the own work, the call wait and the pool wait that
  the shared pass used.
- **`buildRequestClassReach` is new**, in the solver module `request-class-reach`. It gives, for each
  node, the request classes that can reach it. It reads the topology and `carries`, and it does
  not call the solver.

### A finding of the solver for a request class

- **A value that names a request class that no workload declares is a finding.** The finding is
  `solve.unknown-request-class`, a warning with the title "Request class not declared". It names
  each such `carries`, `fanout`, `trafficShare`, `timeoutMs` and `retry` of an edge, and each such
  `rateLimitRps` of a node. The solve does not read the value. A fan-out takes the default of the
  edge, and a `carries` list of such classes carries no traffic.
- **`kzkt check` and `kzkt explain` read it.** A finding of the solver is not a rule, so `ignore`
  cannot name it. It counts under `failOn: warn`, so a build with that setting can go red with
  no change to the design.

### A stated rate limit

No figure moves in a design that states no rate limit.

- **`rateLimitRps` is a new key of a node.** It holds the most requests each second that the node
  lets in, for all traffic or for each request class. It takes a `provenance` entry.
  FORMAT §5.3 has the detail.
- **A node refuses the requests above its limit at once.** A refused request adds no wait and
  uses no capacity. It counts as shed, and in the errors of the node.
- **A limit for each request class refuses only that class.** The error rate, the caller hold and
  the retries of a class read its own share. An autoscaler sizes its fleet on what the limit lets
  in, so a refused request adds no replica and no cost.
- **A new status, `limited`.** The node lets in less than it is offered, and its fleet does not
  saturate or shed. `kzkt solve` prints it in orange, as it prints `shedding`.
- **`NodeState.rateLimit` is new.** It holds `limitRps`, which is absent for a limit for each
  request class, and `conformingRps`, the rate that the limit lets in.
- **Two new commands, `setRateLimit` and `unsetRateLimit`.** A design diff gives
  `rateLimitChanged`.
- **A writer keeps a limit for each request class as a mapping**, also when every value is the
  same. A bare number is one limit that all the traffic of the node shares. FORMAT §5.8 has the
  detail.

### The components

- **A new component, `external-api`, "Third-party API".** A payment provider or an email API:
  a service that the team does not run. It has no ceiling and no queue, and it can state a rate
  limit.
- **`canStateRateLimit` and `fixedReplicas` are new keys of a component.** The first says that a
  node of the component takes a rate limit: an API gateway, a load balancer, a sidecar and a
  third-party API. The second says that the team cannot change its replicas: a client and a
  third-party API.
- **The port of a `client` accepts a `cache`.** The insertion menu ranks the CDN and the
  cache among the suggestions after a client. `accepts` ranks and never forbids, so no design and no rule changes.

### The commands

- **A change of request classes divides the rate limit of a node.** The limit of the first old
  class goes to the classes that share it, in proportion to their entry rates. A limit of 100
  split into reads at 65% and writes at 35% becomes 65 and 35. Each part has two decimals, and the
  last takes the remainder, so the parts add up to the limit. A removed class leaves the limit.
- **`FixUnreachable` has a `reason`**, `beyondCapacity` or `statedRateLimit`. A capacity fix for a
  node that states a rate limit throws it. Before, that fix threw a plain `Error`.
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
- **An import writes a uniform fan-out as the bare value** (2026-12-11). It wrote
  `{ byRequestClass: { default: x } }`, and a workload with no request class `default` read that
  fan-out as 1. So an OpenTelemetry import with a measured fan-out other than 1 moves under such a
  workload. The product owner signed off this change.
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

- **`system.byRequestClass` gives the p50 and the p99 of each request type**, at the entry nodes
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
