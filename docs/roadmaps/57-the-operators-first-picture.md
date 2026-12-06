# Phase 57 — the operator's first picture

**Status:** closed 2026-12-06.

**Goal:** an imported design shows what its input shows, and no more. Each guess of the
import has a mark, and each observed figure sits beside the figure of the board.

> "An import loses services or connections and does not say so." `JOURNEYS.md` §4 gives that
> sentence as a reason for the operator to stop. A guess with no mark is the same defect.

## Why now

The product audit put trust first (`docs/evidence/scope-product-audit.md`, "Triage, on
2026-09-14"). Phase 53 kept work from loss, and Phase 54 corrected the findings and the
summaries. This phase is for the first board that the operator sees. The operator starts from
an import, and the audit found twelve defects between the import and a board that the operator
can trust.

Four observations are about the manifest import. The imported design fails each request at
1×, on a workload that nobody gave (A50). The import drops 35 objects and lists none (A51). It
makes false edges, points each consumer at its broker and makes each edge synchronous (A52).
It makes Valkey an App Server (A53).

Three observations are about the trace import. It takes stream spans and a lag span as
service time (A56). It makes each edge synchronous and points each consumer at its topic
(A57). A measured figure shows float noise (A58).

One observation is about calibration. The board has no place for a figure of the dashboard,
so it cannot show a difference (A59).

Four observations are about corrections. A user cannot mark a figure as measured (A14). The
board cannot change the component of a node (A54). An emptied field keeps its old figure
(A60). A figure that the user types keeps the mark of a measured figure (A61).

## What the investigation found, before the first change

**Both imports reproduce the audit on the fixtures of the journeys.**
`testbeds/product-audit/import-manifest-file.ts` read
`tests/journeys/fixtures/otel-demo-manifests.yaml`, which holds nine workloads. The client
connects to accounting, fraud-detection, frontend-proxy and opensearch, at 2,000 rps each. At
1×, the solve gives a p99 of 602.0 ms and 54.6% errors.

`import-trace-file.ts` read the 50 lines of the trace fixture. All 17 edges are synchronous,
and one of them is `accounting → orders`. The p50 of accounting reads `950.6896999999999` ms.

**The full inputs of the audit are gone.** The trace window of 58.5 MB was never in the
repository. The checkout of the demo no longer exists, and Docker does not run on this machine. So
the figures of flagd in A56 cannot run a second time. The two fixtures cover A50 to A53, A57
and the lag span of A56. The stream span of A56 and the false edges of A52 need synthetic
inputs.

**A50 has three causes, and only one is the rate.** With no Ingress, `entryPointWorkloads`
gives the client an edge to each workload that no workload calls. The form then attaches
`createDefaultWorkload`, which is 2,000 rps of reads, and nothing marks it. Two of the four
workloads with no caller are consumers of Kafka, so the wrong direction of A52 adds two of
the four entries.

**A52: `inferEdges` matches letters, not a host.** It tests
`value.includes(service.metadata.name)`, so the Service `ad` matches each value that
contains those two letters. `passThroughEdge` writes `mode: "sync"` for each edge. Accounting,
checkout and fraud-detection each carry `KAFKA_ADDR: kafka:9092`. A manifest does not say
which of them publishes.

**A53: one hint is absent, and a default has no mark.** `IMAGE_MAPPINGS` names `redis` and
`memcached`. The image of the fixture is `ghcr.io/valkey-io/valkey:9.0.4-alpine3.23`. A
Deployment with an unknown image becomes an App Server, and the design does not record that
the import chose a default.

**A51: `parseManifests` drops an object before a list can name it.** The schema is a union of
four kinds. An object of a different kind fails the parse, and the function returns nothing
for it. The fixture has two such objects: the ConfigMap `grafana-alerting` and the
ServiceAccount `example`.

**A57: the kind of a span gives the direction, and the import does not read it.**
`inferDependencies` makes an edge from the service of a span to its topic, for each span that
names a `messaging.system`. In the fixture, accounting emits `receive orders`, a span of kind
consumer whose `messaging.operation` is `receive`. `measuredEdge` writes `mode: "sync"`.

**A56: `isOwnWork` counts each span that is not a call.** In the fixture, the root span of
accounting is `order-consumed`. It is an internal span of 1,042.2 ms, and it starts before
the consumer waits for a message. Its child `receive orders` takes 91.5 ms. So 950.7 ms of
wait become the p50 of the service. The `documentLoad` span of the browser gives
`frontend-web` 1,360.2 ms in the same way.

**No attribute says that an RPC is a stream.** The gRPC spans of flagd carry one `message`
event for each message. A unary call in the fixture has two: one received and one sent. The
fixture has no stream span.

**A58: no step rounds.** `toDurationMs` divides nanoseconds by one million.
`selfTimesByService` subtracts the time of the children. The node gets the result as it is.

**The trace import has the rate and discards it.** The spans of the fixture cover 32.0 s, and
requests enter `frontend-proxy` 55 times in that window. That is 1.72 requests a second. The
form attaches 2,000 rps.

**A59: the result of an import holds a pair, and the design holds none.**
`ImportResult.observed` is the service time of each service, beside the default of the
registry. The preview shows it once. The spans also hold the response time of each service,
which is the figure that a dashboard shows, and the import does not read it.

**A60, A61, A14: provenance has two writers and no editor.** `NumberField` returns early on
an empty input, and no control in `src/` dispatches `unsetParam`. `setParam` and
`unsetParam` keep the `provenance` entry of the key. Only the two importers write an entry.

**A54: none of the 21 commands changes `component`.** `history.ts` lists them.

**The format is at `@5`, and `provenance.source` is a closed pair.** A new source and a new
key are both additions, so each needs a new version (FORMAT §8.1, rule 0).

**The workload changes through `setWorkload`, not through a command.** So a mark on the rate
must live in the workload section of the file.

**The three rules of kzkt 0.2.0 wait for the next version.** A build at 0.2.0 cannot read
`@6`, so this phase must release kzkt 0.3.0. From 0.3.0, `queue.no-consumer`,
`scale.autoscaler-at-ceiling` and `traffic.shares-over-100` count under `failOn`, as
`CHANGELOG.md` said they would.

## Decisions taken on the way in

The triage and the review agreed the first three. The product owner took the next four on
2026-12-05. The investigation gave decisions 8 to 20. The product owner took decisions 21 to 24
on the same day, each from two or three layouts with a preview. ADR-040 records the principle
behind them.

1. **A manifest import assumes a rate that the design holds.** The header marks that rate as
   assumed.
2. **The trace import records the observed figures of each service.** The board shows them
   beside its own figures. The observed figures are a format addition.
3. **Re-import comes after this phase.** O7.1 and O7.2 need importers that are correct first.
4. **The observed figures live on the node.** `observed` holds `rps`, `p50Ms` and `p99Ms`,
   each optional. The solver never reads them. A user can type them, and the edit is a
   command.
5. **A guess is a third provenance source, `assumed`.** A key of `provenance` is the name of
   the field that it describes: `component`, `replicas`, `mode`, `from`, `to`, `fanout` or a
   setting. The workload gets a `provenance` map for `rps`.
6. **The trace import leaves a span out only on a proven signal.** The signals are a consumer
   `receive`, a poll loop, and a gRPC span that carries more than one message in one
   direction. The preview names the operation that sets the p99 of each service, so the user
   can correct a stream that the import did not prove.
7. **The tests use the two fixtures and synthetic exports.** The demo does not run again in
   this phase.
8. **`@6` covers the three additions.** A design that uses none of them keeps its lower
   version (FORMAT §8.2).
9. **An edit removes the provenance entry of the field that it changes.** `setParam`,
   `unsetParam`, `setReplicas`, `patchEdge`, `reverseEdge` and the new command for the
   component each do so, and an undo puts the entry back. A change to the rate removes the
   entry of the workload.
10. **The client of a manifest import enters at one front door.** An Ingress names the front
    door. With no Ingress, a Service of type `LoadBalancer` or `NodePort` names it. With
    neither, the import takes the workload with no caller that reaches the most workloads, and
    it marks the `to` of that edge as assumed.
11. **An env value names a Service only in the position of a host.** The name must start the
    value or follow `//`, `@`, `=` or a separator. A port, a dot, a path or a separator must
    follow it.
12. **A workload that names a broker publishes to it, unless no workload calls it.** A
    workload with no caller consumes from the broker. The import marks both ends of each such
    edge as assumed, because a manifest states neither direction. Each edge into or out of a
    broker is asynchronous.
13. **A Deployment with an unknown image is an App Server, marked as assumed.** The hints
    gain `valkey`, `keydb` and `dragonfly` for the Cache. The mode of each edge between two
    services is synchronous, marked as assumed.
14. **The preview lists each object that the import did not place, with the reason.** A
    DaemonSet stays in that list. Each service names the collector, so a collector node gives
    each service a synchronous edge to its telemetry.
15. **The rate of a trace import comes from the spans.** It is the number of requests that
    enter the entry service, divided by the time that the spans cover. The workload marks it
    as measured.
16. **A producer span gives an edge to its destination, and a consumer span gives an edge
    from it.** Both are asynchronous. A producer span with a consumer span as its child, in a
    different service, makes no direct edge between the two services.
17. **Service time comes from request work only.** A server span counts, and so does a
    consumer span that handles a message. A span below one of those, in the same service,
    counts too. A span with no kind counts, as before.
18. **The observed latency of a service is the duration of the spans where a request enters
    it.** For a store or a broker with no spans of its own, it is the duration of the client
    spans that call it. An observed p99 needs 100 spans, as a measured p99 does.
19. **A figure from a trace has three significant digits.**
20. **A change of component keeps the node.** The identifier, the name, the replicas and the
    edges stay. The control also removes each setting that the new component does not
    declare, and one undo reverts the change.
21. **The source of a figure is one word beside its label, and the word is a menu.** The words
    are default, stated, measured, derived and assumed. The menu marks the figure as measured,
    removes the mark, or returns the figure to its default. An empty field also returns the
    figure to its default.
22. **A select in the inspector changes the component.** It lists each component of the
    registry by category. The context menu gets no new item.
23. **The observed figures are a table in the inspector.** Each row holds the observed figure,
    the figure of the board and the difference. A latency shows a difference only where the
    rate of the board agrees with the observed rate.
24. **The header shows the dashed mark and the word "assumed" beside an assumed rate.**

## Steps

| Step | Subject                                                                                | Status |
| ---- | -------------------------------------------------------------------------------------- | ------ |
| 0    | The record, the roadmap row and ADR-040                                                | done   |
| 1    | The format: `@6`, with `assumed`, `observed` and a provenance for the workload         | done   |
| 2    | A61, A14: an edit removes the provenance entry, and a command writes one               | done   |
| 3    | A60, A14: each figure shows its source, with a control that returns it to its default  | done   |
| 4    | A54: a command and a control change the component of a node                            | done   |
| 5    | A52, A53: an edge names a host, a broker gets its direction, and each guess has a mark | done   |
| 6    | A50: one front door, and an assumed rate that the design holds                         | done   |
| 7    | A51: the preview lists each object and each span that the import left out              | done   |
| 8    | A57: a message through a broker is asynchronous, in the direction of the message       | done   |
| 9    | A56, A58: service time from request work only, to three significant digits             | done   |
| 10   | A59: the rate from the spans, and the observed figures beside the figures of the board | done   |
| 11   | The browser check, the three journeys and kzkt 0.3.0                                   | done   |

## Done when

- Each of the 12 observations has a test that fails before its step and passes after.
- On the manifest fixture, the client has one edge, and it goes to `frontend-proxy`.
  `valkey-cart` is a Cache. Kafka delivers to accounting and to fraud-detection. The design
  holds at 1×, and the header marks its rate as assumed.
- On the trace fixture, `orders → accounting` is asynchronous. Accounting and `frontend-web`
  carry no measured service time, and the preview says why. The rate comes from the spans.
- A typed figure loses its mark. An emptied field returns to its default. A user can mark a
  figure as measured, and can change the component of a node.
- A node shows its observed figures beside the figures of the board, with the difference in
  percent.
- The O1.1 Redis journey (A53), the O1.4 journey (A51) and the O1.2 broker journey (A57) stop
  being `test.fail`.
- A design that uses no addition of `@6` keeps its version. A solve is identical with
  `observed` present and absent.
- `FORMAT.md` states `@6`. kzkt is 0.3.0, and its record of changes names `@6` and the three
  rules that now count.

## What the build found

- **The solver reads one source.** `hasMeasuredServiceTime` asks if both halves of the
  service-time pair have the source `measured` (`MODEL.md` §2). A typed figure loses that
  source, so `Cs²` of the node returns to its floor of 1 and its latency moves. The solver did
  not change. No other source and no other field reaches a solve.
- **An undo is a batch when the edit removed an entry.** The batch puts the value back first.
  `setProvenance` then puts the entry back. The store computes each inverse from the design
  before the gesture, so one undo also restores the entry after a folded gesture.
- **An edge has no provenance command.** `patchEdge` takes a `provenance`. A patch that names
  `provenance` states the entries as they must be. A patch that does not name it removes the
  entry of each field that it names.
- **A setting can have an entry and no value.** The store drops a `setParam` that writes the
  default (invariant 3). So a user who marks a default as measured writes an entry only.
  `unsetParam` removes that entry, and its inverse puts the entry back.
- **A merge treats a value and its source as one field.** The diff reports
  `provenanceChanged` for each node. A side that marks a figure collides with a side that
  changes the figure, because the mark described the old value.
- **The source menu is a sibling of the `<label>` of its field.** A button in a label also
  activates the control of that label. A click on the menu would then toggle a checkbox
  setting. The label now holds the name only, and `htmlFor` connects it to the field.
- **An emptied field stays empty until the focus leaves it.** The design returns to the
  default at once. The text buffer follows the design, so the default would show while the user
  still types, and the next digit would go after it.
- **A source from outside hides the tier of the registry.** The tier rates the figure of the
  registry. A default that the user marks as measured rests on the measurement.
- **`setComponent` removes no setting.** The reducer never reads the registry.
  `toComponentChange` reads it, and gives one batch that removes the settings and then changes
  the component. A setting stays only when the new component declares the same key with the
  same kind.
- **The inspector had no row for the replicas.** The card changes the count. The Fleet section
  now shows the count, because the source of the count needs a place.
- **A component and a replica count have one choice in the source menu.** The choice is
  "Stated", and it confirms what the import wrote. "Measured" and "Default" have no meaning
  for those two fields.
- **The reducer file went above its limit of 1,000 lines.** A commit before step 4 divides it
  by subject: `dirty-set.ts`, `command-result.ts`, `provenance.ts` and `edge-commands.ts`.
  `commands.ts` keeps the node, group and layout reducers, and `applyCommand`.
- **A reference is not an edge.** `inferEdges` says which workload holds the address of which.
  `import-manifests.ts` then decides the direction and the mode, because that decision needs
  the role of each component: a service, a store or a broker.
- **A workload behind an Ingress has a caller.** The client calls it. So it publishes to a
  broker that it names, although no workload calls it.
- **A call to a store has no mark.** It is synchronous, because a store answers. Only a call
  between two services gets the mark on its mode.
- **The edge panel had no control for the direction.** `Reverse` was only in the context menu
  of the board. The panel now has a Direction row with the mark and a `Reverse` button. The
  product owner did not choose this layout from a preview. It follows decision 21.
- **The preview counts the guesses from the design.** It reads the `assumed` entries, so it
  cannot disagree with the marks in the inspector.
- **Two lines of the source menu changed.** "Stated" and "Derived" must also describe a mode,
  a direction and a component, so they no longer say "figure".
- **The client of the manifest fixture still has two edges after this step.** One goes to
  `frontend-proxy` and one to `opensearch`. Step 6 gives it one front door.
- **A screenshot of the board from headless Chromium has a white band.** The band is as high
  as the Issues panel, and it was there before this phase changed the board. Step 11 examines
  it in a browser with a window.
- **"Holds" is the test of the headroom.** Each node is idle or healthy at 1×. The failure
  rate that each component declares stays, so the demo reads 0.3% errors at a rate that
  holds. The rate ladder starts at 2,000 rps and each step is approximately half of the one
  before.
- **The manifest fixture holds at 1,000 rps.** The p99 is 184 ms. At the old 2,000 rps the
  same design read 54.6% errors.
- **`importManifests` takes the registry as an optional argument, as `importTraces` does.**
  With no registry it gives no workload, and the form attaches the default.
- **A workload behind a Service of type `LoadBalancer` or `NodePort` has a caller.** That
  matters for decision 12 as well as for decision 10.
- **When each workload has a caller, the import still chooses one front door.** It takes the
  workload that reaches the most workloads, from all of them.
- **A store that nothing names has no edge.** `opensearch` of the fixture is on the board and
  idle. Before this step the client sent it the full rate.
- **The word beside "Headline rps" is the same menu as for a figure.** "Stated" confirms the
  rate and changes no value. The header shows the mark only, and the panel shows the
  sentence. A change to the split of reads and writes keeps the mark.
- **An entry of `skipped` is a name and a reason.** The preview puts the names below each
  reason. An importer uses one sentence for one cause, so the preview has one group for it.
- **`readManifests` gives the resources and each object that the parse left out.**
  `parseManifests` stays, and gives the resources only. A document with no `kind` is not an
  object of Kubernetes, and no list names it.
- **A manifest has four reasons.** The kind is not one that the import reads. The object is
  a DaemonSet. The object is a workload, and the fields that the import reads are absent. No
  component matches the image.
- **The trace import counts the spans of a resource that has no service name.** Such a span
  has no node, so the preview gives the count. The spans that the import does not use for a
  service time come at step 9.
- **The story `PartiallyMapped` did not show a list before this step.** It pastes a CronJob,
  and the parse dropped that object. The story now asserts the name.
- **The kind of a span gives the direction first, and the operation gives it second.** In
  the current conventions a `receive` span is of kind client, so the kind alone does not
  decide. The import reads `messaging.operation.type`, and then `messaging.operation`.
- **When no span says the direction, the service points at the destination.** The edge is
  asynchronous, and each end has the mark "assumed". When one span of a service says the
  direction, its spans that say none add no edge.
- **A delivery has a fanout of 1 and no mark.** A consumer can emit a receive span and a
  process span for one message. A count of spans is thus not a count of messages.
- **A producer span with a consumer child keeps a direct edge in one case.** When no span of
  the two names a broker that the import knows, the design has no broker node. The direct
  edge stays, and it is asynchronous.
- **The trace fixture has one messaging span.** It is `receive orders` of accounting. No
  span publishes to `orders`, so `orders` and accounting get no traffic on the board. That
  is what the export shows.
- **Decision 17 covers the poll loop of decision 6.** An internal span counts only when a
  request span is above it in the same service. The root span of accounting has none, so it
  does not count, and no separate test for a loop is necessary.
- **A stream has more than one `message` event in one direction.** The parser reads the
  events of a span for this. It reads the event `rpc.message` too, which is the current
  name.
- **An internal span below a call that the service made does not count.** The same is true
  when its parent is in a different service. In the fixture, 4 internal spans of `frontend`
  are below a client span, and its p50 moved from 2.22 ms to 2.04 ms.
- **`ImportResult.untimed` says why.** It names each service that has no measured service
  time. For a service that has one, it counts the stream spans and the receive spans, by
  operation. Four reasons are for a service and two are for a span.
- **In the fixture, four services have no measured service time.** Accounting waits for a
  message. `frontend-web`, `payment` and `load-generator` have no span that handles a
  request.
- **`telemetry-docs` and `image-provider` measure a p50 of zero.** Their timestamps have a
  resolution of 1 ms. The row stays in the table, and the import writes no figure, as before.
- **The preview shows a measured figure as the node holds it.** The formatter of the board
  showed `0` for 0.0239 ms. Each row also names the operation that sets the p99.
- **The fanout of an edge has three significant digits too.** `toTraceFigure` rounds the
  pair of a service and the fanout.
- **A span carries its start time.** `OtelSpan.startUnixMs` is in whole milliseconds. The
  time that the spans cover goes from the first start to the last end.
- **The rate of the trace fixture is 1.72 rps.** 55 requests entered `frontend-proxy` in
  32 s. The form attached 2,000 rps before. The preview states the count and the time, because
  a rate from 32 s is not a rate from one day.
- **A sample gives a lower rate.** An export that holds one trace in ten shows a tenth of the
  rate. The import cannot see the sample ratio, so the preview says that the real rate can be
  higher.
- **A node state publishes its median.** `NodeState.latencyP50Ms` is the median of the
  request type that sets `latencyMs`. The solver had the figure and did not publish it. No
  other figure moved. `MODEL.md` records the addition.
- **An import writes `observed` on a service and on a store.** A service gets the rate and the
  latency of the spans where a request enters it. A store gets them from the client spans that
  call it. A broker gets them from the publish spans only.
- **A latency of zero is not an observed figure.** It means that the spans carried no usable
  time. `image-provider` and `telemetry-docs` thus get an observed rate and no observed latency.
- **The broker `orders` has no observed figure.** Its one span is a receive, and the duration
  of a receive is a wait.
- **`setObserved` carries the three figures as one set.** An empty set removes the key, so the
  node stays sparse. The inverse restores the set that the node had.
- **The comparison is in the package.** `compareObserved` in `simulation/observed.ts` gives one
  result for each observed figure. The solver does not import it.
- **Two rates agree when they differ by 5% or less.** An import rounds each fanout to three
  significant digits, and that moves the rate of the board by less than 1%. When the rates do
  not agree, a latency row shows the multiple of the rate and no percentage.
- **Each node shows the table, with the exception of a client.** A node with no observed
  figure shows three empty fields, so a user can type the figures of a dashboard.
- **The table says that the model does not read the figures.** A user who types an observed
  p99 can expect the board to change. It does not.
- **The table shows the figure of the board with three significant digits.** The reading
  above it shows 0.13 rps for the same 0.125. The comparison needs the digits that the
  observed figure has.
- **A rate below 10 rps shows two significant figures.** The header showed `2 rps` for the
  measured 1.72. `formatRps` kept two figures only below 1 rps. A whole number stays as it is.
- **On the trace fixture, the board has the observed rate at 8 of 11 nodes.** The three
  others get traffic that does not go through the front door. The browser calls
  `image-provider` and `telemetry-docs`, and services call `flagd` with no request above
  the call. The table shows each difference, which is its function.
- **A call that a service starts is not a request into the service.** `cart` served four
  requests and made one call to `flagd` with no request above it. The import counted five
  requests, so the fanout to the cache was 4 ÷ 5. The board gave `valkey-cart` 0.1 rps, and
  the spans show 0.125. The table found this.
- **A client span or a producer span with no parent does not count as a request.** A service
  that no request enters is the exception: its own calls are its count. The fanout of
  `cart` to the cache is now 1, and the board gives the cache 0.125 rps.
- **The fanout of `frontend-web` to `frontend-proxy` moved from 0.923 to 12.** The browser
  has one `documentLoad` span and 12 calls. No traffic reaches `frontend-web` on the board,
  so no rate moved.
- **kzkt is 0.3.0.** `CHANGELOG.md` names `@6`, and says that a build at 0.2.0 cannot read it.
  `queue.no-consumer`, `scale.autoscaler-at-ceiling` and `traffic.shares-over-100` count under
  `failOn` now. The test that held `queue.no-consumer` at 0.2.0 expects a failure.
- **No rule is new in 0.3.0, so the note "reported and not blocking" has no rule to show.** A
  test of the reporters gives the list by hand, in each of the three formats. The exit code of
  that case has no test until a rule is new again.
- **A test compares the version of the command line with the version of the package.** The
  two were equal by hand before.
- **The browser check ran as a spec against the dev server**, on the two fixtures. It printed
  what the board showed, and kept screenshots:

  | Observation        | What the board showed                                                             |
  | ------------------ | --------------------------------------------------------------------------------- |
  | A50                | One edge from the client, to `frontend-proxy`. "assumed" beside the rate          |
  | A51                | Each object of the manifests that the import did not place, under its reason      |
  | A53                | `valkey-cart` as a Cache                                                          |
  | A54                | `cart` changed from App Server to Worker. It kept its name and its edges          |
  | A56, A58           | "The import took no service time from these:", with accounting under its reason   |
  | A57                | `orders → accounting`, asynchronous                                               |
  | A59                | "The rate is 1.72 rps: 55 requests entered frontend-proxy in 32 s." and `1.7 rps` |
  | A59                | On `cart`: rate 0.125 beside 0.125, `0%`. p50 5.3 beside 3.7, `−30%`              |
  | A14, A52, A60, A61 | The steps 2, 3 and 5 recorded these, each with its own look at the board          |

- **The white band above the board is only in headless Chromium.** Each screenshot of the
  board showed 160 px of white under the header. The canvas has the correct size there. A
  Chromium with a window paints the board to the top, so the product has no defect.
- **All 26 journeys pass.** The only failures are the ones that the suite expects: A41 and
  A70. The import journey has five new tests. They cover the front door, the assumed rate, the
  change of component, the measured rate, the untimed services and the observed figures.
- **O1.2 and O1.6 hold.** O1.1 stays partial. The import does not read the range of a
  `HorizontalPodAutoscaler`. The preview lists that object as one that it did not read. O1.4
  stays partial: a service with no span has no node, and only a second input can name it.
- **O2.2 is partial, and this is the first calibration result of the product.** The board
  shows its figure beside the observed figure, with the difference. The rates agree at eight
  nodes of the demo. There, the median differs by 0% and by 7% at two services, and by 30% to
  107% at four. The two stores differ by 68% and by 426%, because a store keeps the service
  time of the registry. The import does not take the latency that a caller saw as the service
  time of a store.
- **O2.3 stays partial.** The table is on each node. Nothing names the node that adds the most
  to a difference.
- **Done when, checked.** Each criterion holds. Each of the 12 observations has a test that
  failed before its step.
