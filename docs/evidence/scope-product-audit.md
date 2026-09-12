# The product audit: three personas, three kinds of system

_Started 2026-09-11. This note holds the scope and the method. The observations follow as the
audit runs._

## Status

The product owner decided the scope on 2026-09-11, and reviewed this plan and the stories in
`docs/reference/JOURNEYS.md` the same day. Step 2 ended on 2026-09-11. It gave the settings
tables, the rule table, the coverage matrix, the filler design and 21 observations, A1 to A21.
Step 3 is next.

The filler design is not on the board yet. A design file enters the app only through a
repository with a remote, so the repository choice moves from step 5 to step 3. "Still open"
at the end of this note has the detail.

## Why now

Phase 52 closed on 2026-09-10, and no work is in progress. Each audit before this one examined
one layer of the product:

| Note                              | Dated      | What it examined                                    |
| --------------------------------- | ---------- | --------------------------------------------------- |
| `scope-simulation-audit.md`       | 2026-09-01 | The solver, read against its own reasoning          |
| `scope-competitor-hands-on.md`    | 2026-09-02 | One three-tier design, built in two products        |
| `scope-competitor-replication.md` | 2026-09-03 | Twelve competitor examples, rebuilt on the registry |
| `scope-board-ux.md`               | 2026-09-07 | The layout of cards                                 |
| `scope-edge-model.md`             | 2026-09-10 | The layout of edges                                 |

No audit followed a user from a goal to a decision. That path crosses every layer, and a defect
can live between two layers that each pass their own audit. Phase 40 is the evidence: 1,748
tests passed through four defects, and a person found all four in the running app.

## The scope: ten decisions taken on 2026-09-11

| Decision         | Choice                                                                           | Reason                                                                                                                        |
| ---------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Personas         | The decision maker, the operator and the reviewer                                | One persona for each claim the product makes: it reasons on defaults, it sizes on measured figures, and a design lives in git |
| Stories          | Journeys of numbered stories, written before the audit opens the app             | A story written after the audit describes today's app, not the need                                                           |
| Systems          | Two decision pairs, the OpenTelemetry demo, and stress designs                   | A multi-region system was offered and not chosen                                                                              |
| Building         | By hand in the UI for the first design of each persona. As files for the rest    | The first build audits the gestures. A 250-node board built through browser automation tests the automation, not the product  |
| Defects          | Record them. Do not fix them during the audit                                    | A fix during the audit makes the audit narrower. A solver number move needs sign-off in any case                              |
| Performance      | A lens of its own, measured on a production build                                | The product owner added it on 2026-09-11                                                                                      |
| Trace input      | Run the OpenTelemetry demo on this machine, with Docker Compose                  | A running demo gives traces for O1, a system to calibrate against for O2, and a real incident for O8                          |
| Predictions      | The audit writes its own answer for each decision pair before it opens the board | With no prediction, the audit accepts what the board says. The prediction is the check                                        |
| Fresh pass       | One pass by someone who has not read the code                                    | The auditor knows where each control is, and that knowledge hides friction                                                    |
| Performance tool | Playwright and the Chrome DevTools Protocol, not the browser extension           | The protocol forces a garbage collection, slows the CPU, and records traces                                                   |

## Five lenses, and seven kinds of observation

The audit examines the product through five lenses:

1. **The journeys.** Each story in `JOURNEYS.md` gets a result: holds, partial, fails, or
   declined.
2. **The mental model**, which `JOURNEYS.md` U6 states. For each of the 19 components, a table
   lists the settings that a developer expects to find. It says if each setting exists, and if
   it behaves like the real product. For each of the 19 rules, a table says if the rule fires
   when a developer expects a warning. It also says if the rule stays silent in other cases.
3. **The limits of the model.** What a user wants to say and cannot, and where a number is
   wrong. `MODEL.md` §7 and §8 list the limits that are already known. The audit cites them. It
   does not report them again as new.
4. **Performance.** A section below gives the method.
5. **Defects and friction.** What does not work, and what works slowly.

**One pass comes from someone who does not know the code.** The auditor knows where each control
is, and that knowledge hides friction. A subagent that gets only the persona brief and a goal
tests D1 to D3 on the feed pair, in the browser. A colleague for 30 minutes is the alternative.
Observations of kind `friction` from that pass count the same as the auditor's.

Each observation gets one kind:

| Kind       | Meaning                                                                                         |
| ---------- | ----------------------------------------------------------------------------------------------- |
| cannot say | The user cannot express what they mean in a design                                              |
| misleads   | A number is wrong, or the app implies more than the model says                                  |
| friction   | The task works, but it is slow or hard to find                                                  |
| scale      | The app stops, or becomes slow, above a size                                                    |
| defect     | The app does not do what it says                                                                |
| vocabulary | A word on screen is not the word that a developer uses at work                                  |
| declined   | A story asks for something that an ADR declined. The observation cites the ADR. It is not a gap |

Each observation also gets a severity:

| Severity | Meaning                                                                                   |
| -------- | ----------------------------------------------------------------------------------------- |
| 1        | The persona cannot finish the journey. Every observation of kind `misleads` is severity 1 |
| 2        | The persona finishes the journey, but with a workaround or with extra time                |
| 3        | The persona sees it, and it does not stop them                                            |

`misleads` is always severity 1 because of a rule in `CLAUDE.md`. Overclaiming loses an
engineering team permanently the first time that they check a number against reality.

An observation has an identifier (A1, A2, and so on), a kind, a severity and the story that it
came from. It also has a reproduction: the design file, the steps, what the audit expected, and
what it saw. An observation of kind `friction` or `defect` also has a screenshot or a GIF.

## Three kinds of system, and the coverage they must reach

### Two decision pairs, for the decision maker

- **The home feed.** Fan-out on write, compared to fan-out on read.
- **Checkout.** A synchronous payment request, compared to a payment request through a queue.

Each pair is two designs and one workload. The first design of each pair is built by hand, in
the UI.

**The audit predicts before it looks.** Before it opens the board on a pair, the audit writes its
own answer from arithmetic on paper. The answer says which option holds, which node saturates
first, and at approximately which multiplier. Where the board disagrees, one of the two is
wrong, and the observation says which.

### The OpenTelemetry demo, for the operator

`open-telemetry/opentelemetry-demo` is a web shop of approximately 20 services. It uses Kafka,
Valkey, PostgreSQL and an Envoy front proxy, and its licence is Apache-2.0. It ships Kubernetes
manifests, so it gives the manifest importer a real input. The importer reads Deployment,
StatefulSet, Service and Ingress objects.

**The demo runs on this machine, with Docker Compose.** A running demo gives three inputs that a
file cannot give:

- **Traces for O1.** The demo emits traces when it runs, and the trace importer reads OTLP JSON.
- **A system to calibrate against, for O2.** A load generator sends a known traffic, and the
  demo's Grafana and Jaeger show the real p50 and p99. With no running system, O2 has nothing to
  compare with.
- **An incident for O8.** The demo has failure flags, for example a payment failure and Kafka
  queue problems. A flag that the audit enables during a load run makes a real incident, with
  its traffic and its traces.

### Stress designs, for performance

`JOURNEYS.md` U5 promises 250 nodes. The stress designs go to 1,000 nodes, to find where the
promise stops.

`tests/bench/designs.ts` already generates a tree of any size, with retries and without them. The
audit uses it where it fits, and adds the shapes that it does not make:

| Shape              | Sizes                                          |
| ------------------ | ---------------------------------------------- |
| Tree               | 25, 100, 250, 500 and 1,000 nodes              |
| Deep chain         | 20 levels                                      |
| Wide fan-out       | 50 edges from one node                         |
| Cycle              | One loop of 5 nodes, with retries on each edge |
| Many request types | 20 request types in one workload               |

### Coverage

The systems together must use each component, each rule and each edge property at least one
time. Step 2 adds a coverage matrix to this note. If a cell stays empty at the end, the matrix
says why.

**One filler design covers the rest.** The feed, checkout and the demo do not use every
component. The probable gaps are the realtime server, the vector store, cold storage, the CDN,
pub/sub and the sidecar, and step 2 confirms the list. Step 2 also writes one design file that
uses each component that the three systems do not reach. It has no journey. It exists only to
fill the matrix.

The built designs go in `docs/evidence/testbeds/product-audit/`, as `.design.yaml` files. They
can become fixtures later.

## Performance: what the audit measures, and how

**The audit measures a production build, not `pnpm dev`.** A development build compiles each
route on its first request, and React runs its development checks. A user gets neither.

**The measurements run in Playwright, through the Chrome DevTools Protocol.** Playwright 1.62 and
its Chromium are already installed for the story suite. The journeys run in Chrome, through the
browser extension. The machine is an Apple M3 with 24 GB of memory, on macOS 26.6.2. The first
measurement records the version of Chromium.

**Only the interactive measures run at each size.** They are open time, edit to answer, answer
lag, the two frame times, memory and arrange. Each one runs five times at each size. The note
records the median and the worst of the five, with the unit and the method. Git, import, client
JavaScript and `kzkt check` run one time each, on one design. The solver alone runs at each size,
because `pnpm bench` already does that.

**The interactive measures also run slow, at 250 nodes only**, because U5 promises 250 nodes.
The slow run slows the CPU 4× through the protocol. The M3 is faster than the machine of a
typical user, so the full-speed figures flatter the app. The 4× slowdown is a stand-in for a
slower laptop, not a calibrated model of one.

| Measure                       | Method                                                                                                          | Target    |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------- | --------- |
| Open time                     | From the navigation to the first drawn node                                                                     | 2.5 s     |
| Edit to answer                | From an edit in the inspector to the board with the new answer                                                  | 100 ms    |
| Answer lag, traffic drag      | During a 5 s drag of the traffic slider: from the slider at a value to the board with the answer for that value | 100 ms    |
| Solve round trip              | A wrapper on the solve worker's `postMessage` and `onmessage`, injected from the page                           | —         |
| Headroom ladder               | The same wrapper, on the ladder request                                                                         | —         |
| Frame time, pan and zoom      | A `requestAnimationFrame` sampler for 5 s, during a pan and zoom that a script sends                            | 16.7 ms   |
| Frame time, traffic animation | The same sampler, with no input                                                                                 | 16.7 ms   |
| Arrange                       | From the command to the new layout                                                                              | —         |
| Memory                        | The heap after a forced garbage collection, at each size, and each minute during 10 minutes of edits            | no growth |
| Client JavaScript             | The bytes of JavaScript that the design route loads, from the network log                                       | —         |
| Git                           | The time to commit, push and open a repository that holds a large design                                        | —         |
| Import                        | The time to import the demo's manifests, and one trace file                                                     | —         |
| `kzkt check`                  | The wall time of the CLI on the 250-node design                                                                 | —         |
| Solver alone                  | `pnpm bench` at each size                                                                                       | —         |

The targets come from outside the project:

- **100 ms** is the limit in the RAIL model for a response that feels immediate.
- **16.7 ms** is the time for one frame at 60 frames each second, also from the RAIL model.
- **2.5 s** is the Core Web Vitals threshold for a good Largest Contentful Paint.

A dash means that the audit records the number and sets no target yet.

**The memory test forces a garbage collection before each reading**, through the protocol. If
the heap grows after a collection, the app keeps memory that it does not use.

**A frame over the target gets a trace.** The protocol records where the time of that frame went,
so the note can name the work that made it slow.

**The traffic drag has its own measure** because a drag is not one edit. The slider sends a new
value on each frame, and the board must keep the answer close to the value on screen.

**The solver alone is the reference, not a target.** It says how much of an in-app number is the
solve. The remainder is the work around the solve. `scope-solver-performance.md` has the earlier
measurement. At 251 nodes, the main thread used 1.5 ms for each round trip, and the solve took 11
to 25 ms. The audit measures those figures again.

## Step 2: the mental model, the coverage matrix and the filler

### How step 2 checked each component and each rule

Step 2 used three methods. Each one checks something that the other two cannot.

1. **A probe script**, `docs/evidence/testbeds/product-audit/mental-model-probes.ts`. It solves
   small designs, changes one setting, and prints what moved. The M-probes change one setting
   on one component. The R-probes put each rule in a design where it must fire, and in a near
   miss where it must stay silent. The G-probes are cases where a developer expects a warning.
2. **A board survey.** The audit placed one card of each of the 19 components on a new local
   design, "Audit component survey", with the palette. It read each card and each inspector, and
   it connected two edges.
3. **The filler design**, `docs/evidence/testbeds/product-audit/filler.design.yaml`. `kzkt check`
   and probe F solve it.

Run the probes with `pnpm exec tsx docs/evidence/testbeds/product-audit/mental-model-probes.ts`.
When a probe or the CLI found an observation, the printed output is the reproduction. That
output stands in for the screenshot that the plan asks for. The screenshots of the board survey
are in `docs/evidence/testbeds/product-audit/screens/`.

### What a user can set, and where

| Where                | What the user sets there                                                                                               |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| The card             | Replicas                                                                                                               |
| The node inspector   | Name, the autoscaler (on or off, ceiling, target), the parameters of the component, implementation notes               |
| The edge inspector   | Name, mode (synchronous or asynchronous), network time, carries, fan-out, share, attempts, retry budget, timeout       |
| The group inspector  | Label, tags, members                                                                                                   |
| The workload panel   | Headline rate. For each request type: name, source, share or fixed rate, read or write                                 |
| The design file only | `awaited`, circuit breaker, fallback, backoff, jitter, `owners`, `provenance`, nested groups, profiles, `payloadBytes` |
| Nowhere              | Throughput for each replica, error rate, instance size                                                                 |

Probe M0 lists the parameters of each component. Four components have no numeric parameter: the
SQL Store, the Object Store, Cold Storage and the Pub/Sub Topic. Two solver fields,
`rpsPerReplica` and `errorRate`, have no parameter on any component.

### Settings that apply to every component

| Setting that a developer expects   | On the board                                                   | Moves like the product                                           | Evidence          |
| ---------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------- | ----------------- |
| Replicas                           | The card                                                       | Yes. Capacity and cost scale with the count                      | M1, M5, M7        |
| Autoscaler: floor, ceiling, target | The inspector                                                  | Yes. The fleet grows with the offered load, and the cost follows | M1                |
| Throughput for each replica        | No                                                             | —                                                                | M0, A1            |
| Error rate                         | No                                                             | —                                                                | M0, A1            |
| Instance size                      | No                                                             | —                                                                | A1                |
| Zone or region                     | No field. A group tag and the network time of an edge stand in | Step 3 tests it, in D3.7                                         | —                 |
| Owner                              | A group with the `ownership` tag, and `owners` in the file     | One rule reads the tag                                           | `CLAUDE.md`, open |
| A figure that the user measured    | No. Only the two importers write `provenance`                  | —                                                                | A14               |

### Components: most settings move correctly, seven do not

"Moves like the product" compares the direction of each change with the real product that the
component names. A dash means that the setting is not on the board.

**Compute**

| Component       | Setting that a developer expects       | On the board                   | Moves like the product                                 | Evidence |
| --------------- | -------------------------------------- | ------------------------------ | ------------------------------------------------------ | -------- |
| App Server      | Handler time, p50 and p99              | Yes: "Service time"            | Latency: yes. Throughput ceiling: no                   | M1, A2   |
|                 | Thread pool size                       | Yes: "Concurrency per replica" | No. Only the status changes                            | M2, A3   |
|                 | CPU and memory of a replica            | No                             | —                                                      | A1       |
| Worker          | Job time                               | Yes                            | Latency: yes. Throughput ceiling: no                   | M3, A2   |
|                 | Prefetch                               | Yes: "Concurrency per replica" | No. Only the status changes                            | M3, A3   |
|                 | A consumer for each partition, at most | No                             | —                                                      | M18, A5  |
|                 | Lag when the worker is too slow        | No                             | The excess is lost at the worker. Known: `MODEL.md` §7 | M3       |
| Realtime Server | Connections for each replica           | Yes                            | Yes. Twice the connections holds twice the join rate   | M4       |
|                 | Connection lifetime                    | Yes                            | Yes. Twice the lifetime halves the join rate           | M4       |
|                 | Messages over a connection             | No                             | Its caveat says so                                     | registry |

**Proxies**

| Component            | Setting that a developer expects           | On the board                     | Moves like the product                    | Evidence |
| -------------------- | ------------------------------------------ | -------------------------------- | ----------------------------------------- | -------- |
| Load Balancer        | Added latency                              | Yes                              | Yes                                       | M5       |
|                      | Connections for each replica               | Yes                              | No. Only the status changes               | M6, A3   |
|                      | One instance is a single point of failure  | Its caveat says so               | No rule fires                             | G, A20   |
| API Gateway          | Added latency of authentication and policy | Yes                              | Yes                                       | M7       |
|                      | Rate limit                                 | No                               | —                                         | A1       |
| Service Mesh Sidecar | Added latency for each hop                 | Yes                              | Yes. Five hops add five times the latency | M8       |
|                      | One mesh sidecar for each service replica  | No. It has its own replica count | It saturates alone                        | M8, A15  |
|                      | Retries and timeouts of the mesh           | On the edge                      | Yes                                       | M21      |

**Caches**

| Component | Setting that a developer expects | On the board                                | Moves like the product                               | Evidence |
| --------- | -------------------------------- | ------------------------------------------- | ---------------------------------------------------- | -------- |
| Cache     | Hit rate                         | Yes                                         | Yes. The store gets the misses                       | M9       |
|           | Writes go through to the store   | Yes, with "Carries" on the edge             | Yes                                                  | M9       |
|           | Memory size and working set      | No. The hit rate is a figure the user gives | `cache.yaml` says so                                 | registry |
|           | TTL and eviction                 | No                                          | Its caveats say so                                   | registry |
| CDN       | Hit rate                         | Yes                                         | Yes                                                  | M10      |
|           | Bandwidth and object size        | No                                          | Known: `payloadBytes` reaches nothing, `MODEL.md` §6 | —        |
|           | A fleet of points of presence    | Replicas                                    | `cache.single-instance` fires at one replica         | F, A10   |

**Datastores**

| Component       | Setting that a developer expects        | On the board                               | Moves like the product                        | Evidence |
| --------------- | --------------------------------------- | ------------------------------------------ | --------------------------------------------- | -------- |
| SQL Store       | Read replicas                           | Yes: replicas                              | Yes. Reads scale and writes do not            | M11      |
|                 | A write costs more than a read          | Registry only                              | Yes. A write costs twice a read               | M11      |
|                 | Query latency, `max_connections`        | No                                         | —                                             | A1       |
|                 | A bigger machine                        | No. Its caveat names it as the repair      | —                                             | A1       |
| NoSQL Store     | Shards                                  | Yes                                        | Yes. Shards set the write ceiling             | M12      |
|                 | Key skew                                | Yes                                        | Yes. Replicas help again past the shard count | M12      |
|                 | Partitioning strategy                   | Yes                                        | No. It reaches no number                      | M12, A9  |
|                 | Replication factor                      | Replicas divided by shards                 | Yes                                           | M12      |
|                 | Latency, consistency level              | No                                         | —                                             | A1       |
| Key-value store | Partitions                              | Yes                                        | Yes. Writes scale with partitions             | M13      |
|                 | Persistence and eviction                | No                                         | Its caveats say so                            | registry |
| Search Index    | Shards                                  | Yes                                        | Yes. Shards set the indexing ceiling          | M14      |
|                 | Query cost, refresh interval            | No                                         | —                                             | A1       |
| Vector Store    | Shards                                  | Yes                                        | Yes                                           | M14      |
|                 | Index type and recall                   | No                                         | —                                             | A1       |
| Object Store    | Prefixes                                | Replicas                                   | Reads: yes. Writes: no                        | M15, A6  |
|                 | A lower limit for writes than for reads | No                                         | —                                             | M15, A6  |
|                 | Refuse, not queue, above the limit      | Registry only                              | Yes, from 90% of the documented limit         | M15      |
|                 | Durable across zones, with no replicas  | —                                          | `spof.single-instance-store` fires            | G, A10   |
| Cold Storage    | Retrieval tier                          | No. The registry sets expedited, 3 minutes | —                                             | A1       |
|                 | Restore quota                           | No. Replicas multiply it                   | No                                            | M16, A7  |
|                 | Archive writes                          | —                                          | No. A write costs a restore                   | M16, A7  |

**Async**

| Component     | Setting that a developer expects      | On the board                                    | Moves like the product                  | Evidence |
| ------------- | ------------------------------------- | ----------------------------------------------- | --------------------------------------- | -------- |
| Message Queue | Maximum depth                         | Yes: "Max depth"                                | No. It changes no loss                  | M17, A8  |
|               | Enqueue time                          | Yes                                             | Yes. It stays off the caller's budget   | M17      |
|               | Request and reply over the queue      | File only                                       | Yes                                     | M17, A13 |
|               | Visibility timeout, dead-letter queue | No                                              | —                                       | —        |
|               | A queue with no consumer fills up     | —                                               | No. It reads healthy                    | G, A12   |
| Event Stream  | Partitions                            | Yes                                             | No. They do not limit consumers         | M18, A5  |
|               | Key skew                              | Yes                                             | Partly. It reaches the append rate only | M18, A5  |
|               | A second consumer group               | A second edge                                   | Yes. Each group gets the full load      | M18      |
|               | Retention                             | No                                              | —                                       | —        |
| Pub/Sub Topic | Subscribers                           | Edges                                           | Yes. Each subscriber gets the full load | M19      |
|               | Filter policy                         | Edge share                                      | Yes                                     | M19      |
|               | Managed, with no replicas             | —                                               | `spof.single-instance-store` fires      | G, A10   |
| Client        | Retries                               | On the edge                                     | Yes                                     | M21      |
|               | No capacity, no queue                 | The inspector shows a backlog and an autoscaler | No                                      | A18      |

Seven settings that exist do not move like the product:

- service time, on the App Server and the Worker (A2)
- concurrency, on the App Server, the Worker, the Load Balancer and the API Gateway (A3)
- the partitioning strategy of the NoSQL Store (A9)
- the maximum depth of the Message Queue (A8)
- the partitions of the Event Stream (A5)
- the replicas of the Object Store, for writes (A6)
- the replicas of Cold Storage (A7)

### Edge settings: all move correctly, and five are in the file only

| Setting                           | In the edge inspector               | Moves like the product                                  | Evidence      |
| --------------------------------- | ----------------------------------- | ------------------------------------------------------- | ------------- |
| Mode: synchronous or asynchronous | Yes                                 | Yes. Asynchronous is off the caller's budget            | M21           |
| `awaited`                         | No. File only                       | Yes. The caller waits for the consumer                  | M17, M21, A13 |
| Fan-out                           | Yes                                 | Yes. Fan-out 2 puts 18,000 rps on a target of 9,000     | M21           |
| Share                             | Yes                                 | Yes. Absent is 100%, not an even split                  | M20           |
| Carries                           | Yes, with two request types or more | Yes                                                     | M9            |
| Network time                      | Yes                                 | Yes. It is inside the timeout                           | M21           |
| Timeout                           | Yes                                 | Yes. The p99 falls and the errors increase              | M21           |
| Attempts                          | Yes                                 | Yes. Three attempts put 27,000 rps on a target of 9,000 | M21           |
| Retry budget                      | Yes                                 | Yes. A budget of 10% limits the target to 9,900 rps     | M21           |
| Backoff and jitter                | No. File only                       | No delay. Known: `MODEL.md` §7                          | M21           |
| Circuit breaker                   | No. File only                       | The open share is a figure the user gives, ADR-018      | M21, A13      |
| Fallback                          | No. File only                       | Yes. Staleness is not modelled, `MODEL.md` §7           | M21, A13      |

### Rules: all 19 fire and stay silent as written, and four have a flaw

Each R-probe row gives the design where the rule must fire, and the near miss where it must not.
All 19 rules fire, and all 19 stay silent in their near miss.

| Rule                                    | A developer expects a warning when                                 | Near miss                      | Flaw                                                              |
| --------------------------------------- | ------------------------------------------------------------------ | ------------------------------ | ----------------------------------------------------------------- |
| `async.silent-loss`                     | A publish goes into a queue that refuses work                      | The edge is `awaited`          | —                                                                 |
| `breaker.would-be-tripping`             | A fifth of the requests on an edge with a breaker time out         | No breaker                     | —                                                                 |
| `cache.is-the-store`                    | Writes go into a cache with no store behind it                     | Reads only                     | —                                                                 |
| `cache.on-write-path`                   | Writes go through a cache to its store                             | Writes routed past it          | —                                                                 |
| `cache.single-instance`                 | One cache holds back most of the reads of its store                | Two replicas                   | Fires on a CDN, A10                                               |
| `datastore.hot-partition`               | Key skew takes a third of the capacity of a store                  | An even key                    | —                                                                 |
| `fanout.into-loaded-dependency`         | A fan-out goes into a target above 80%                             | The same fan-out at light load | —                                                                 |
| `network.cross-zone-sync-call`          | A synchronous request crosses a trust zone                         | Asynchronous                   | Fires on nested groups, A11. Fires after the hop has a price, A19 |
| `network.timeout-inside-the-round-trip` | The timeout is at or below the network time                        | Timeout 200 ms                 | —                                                                 |
| `ownership.crosses-into-datastore`      | A service reads the store of another team                          | One team owns both             | —                                                                 |
| `queue.consumer-cannot-keep-up`         | The consumer behind a queue saturates                              | Eight workers                  | —                                                                 |
| `realtime.held-connection-sync`         | A held connection is on the caller's budget                        | Asynchronous                   | —                                                                 |
| `solve.retry-storm`                     | Retries multiply the load on a saturated target                    | A retry budget of 10%          | —                                                                 |
| `retry.without-timeout`                 | An edge retries with no timeout                                    | A timeout                      | —                                                                 |
| `scale.fixed-fleet-saturated`           | A fixed fleet saturates                                            | An autoscaler                  | —                                                                 |
| `service.blocked-not-busy`              | Threads wait on a slow dependency                                  | 1,024 threads                  | Its advice is wrong, A4                                           |
| `spof.replicas-share-deployment`        | All replicas of a store are in one deployment group                | No group                       | —                                                                 |
| `spof.single-instance-store`            | One replica holds data                                             | Two replicas                   | Fires on managed services, A10                                    |
| `sync.no-timeout-into-saturated`        | A synchronous request with no timeout goes into a saturated target | A timeout                      | —                                                                 |

**Five cases where a developer expects a warning have no rule.** Probe G shows them:

- One load balancer in front of a fleet. Its own caveat calls it a single point of failure. A20.
- An autoscaler at its ceiling that still saturates. The docstring of `NodeInstance.autoscale`
  says "a fleet pinned at its limit is a finding". Only the red status says it. A20.
- A queue with no consumer. It reads healthy at any rate. A12.
- The outbound shares of a node sum to more than 100%. A comment in `edge-panel.tsx` calls it
  "a claim worth a RULE". A20.
- Retries on an edge that carries writes. Nothing in the model knows if a write is idempotent.
  A20.

### Coverage matrix: what each system must reach

"✓" means a built design uses it, and a solve confirmed it. "Planned" means that the step that
builds the system must add it. The feed pair and the checkout pair are step 3. The demo is
step 4. The stress designs are step 7. The probes are not a system, and their column shows the
headless check only.

**Components**

| Component            | Feed pair | Checkout pair | Demo    | Stress  | Filler | Probes |
| -------------------- | --------- | ------------- | ------- | ------- | ------ | ------ |
| Client               | planned   | planned       | planned | planned | ✓      | ✓      |
| Load Balancer        | planned   |               |         |         |        | ✓      |
| API Gateway          |           | planned       |         |         | ✓      | ✓      |
| Service Mesh Sidecar |           |               |         |         | ✓      | ✓      |
| App Server           | planned   | planned       | planned | planned | ✓      | ✓      |
| Worker               | planned   | planned       |         |         | ✓      | ✓      |
| Realtime Server      |           |               |         |         | ✓      | ✓      |
| Cache                | planned   |               |         |         | ✓      | ✓      |
| CDN                  |           |               |         |         | ✓      | ✓      |
| SQL Store            | planned   | planned       | planned |         |        | ✓      |
| NoSQL Store          | planned   |               |         | planned |        | ✓      |
| Key-value store      | planned   | planned       |         |         |        | ✓      |
| Search Index         |           |               |         |         | ✓      | ✓      |
| Vector Store         |           |               |         |         | ✓      | ✓      |
| Object Store         |           |               |         |         | ✓      | ✓      |
| Cold Storage         |           |               |         |         | ✓      | ✓      |
| Message Queue        |           | planned       |         |         |        | ✓      |
| Event Stream         | planned   |               | planned |         |        | ✓      |
| Pub/Sub Topic        |           | planned       |         |         | ✓      | ✓      |

The plan named six probable gaps. Step 2 confirmed them and found two more, the Search Index and
the Object Store. The filler also has a Pub/Sub Topic, because the checkout pair is not built
yet.

The demo column rests on the Kubernetes importer. It maps `kafka` to an Event Stream and
`postgres` to a SQL Store. It maps each other Deployment to an App Server. Valkey matches no
image hint, so step 4 expects it as an App Server.

**Rules**

| Rule                                    | Feed pair | Checkout pair | Filler | Probes |
| --------------------------------------- | --------- | ------------- | ------ | ------ |
| `async.silent-loss`                     |           | planned       |        | ✓      |
| `breaker.would-be-tripping`             |           | planned       |        | ✓      |
| `cache.is-the-store`                    |           |               | ✓      | ✓      |
| `cache.on-write-path`                   |           |               | ✓      | ✓      |
| `cache.single-instance`                 | planned   |               | ✓      | ✓      |
| `datastore.hot-partition`               | planned   |               |        | ✓      |
| `fanout.into-loaded-dependency`         | planned   |               |        | ✓      |
| `network.cross-zone-sync-call`          |           |               | ✓      | ✓      |
| `network.timeout-inside-the-round-trip` |           |               | ✓      | ✓      |
| `ownership.crosses-into-datastore`      |           |               | ✓      | ✓      |
| `queue.consumer-cannot-keep-up`         | planned   |               |        | ✓      |
| `realtime.held-connection-sync`         |           |               | ✓      | ✓      |
| `solve.retry-storm`                     |           | planned       |        | ✓      |
| `retry.without-timeout`                 |           | planned       |        | ✓      |
| `scale.fixed-fleet-saturated`           | planned   |               |        | ✓      |
| `service.blocked-not-busy`              |           | planned       |        | ✓      |
| `spof.replicas-share-deployment`        |           |               | ✓      | ✓      |
| `spof.single-instance-store`            |           |               | ✓      | ✓      |
| `sync.no-timeout-into-saturated`        |           | planned       |        | ✓      |

This table has no column for the demo or the stress designs, because no rule depends on them.
The cycle among the stress designs must reach the findings that the solver reports about a loop,
for example `solve.did-not-converge`.

**Edge, node, group and workload settings**

| Setting                                                | Feed pair | Checkout pair | Demo    | Stress  | Filler       |
| ------------------------------------------------------ | --------- | ------------- | ------- | ------- | ------------ |
| Mode: synchronous and asynchronous                     | planned   | planned       | planned | planned | ✓            |
| `awaited`                                              |           | planned       |         |         |              |
| Fan-out above 1                                        | planned   |               |         | planned | ✓            |
| Share                                                  |           | planned       |         |         | ✓            |
| Carries                                                | planned   |               |         |         | ✓            |
| Network time                                           |           | planned       |         |         | ✓            |
| Timeout                                                |           | planned       |         | planned | ✓            |
| Retry: attempts and budget                             |           | planned       |         | planned | ✓            |
| Retry: backoff and jitter                              |           |               |         |         | ✓            |
| Circuit breaker, with `openFraction`                   |           | planned       |         |         | ✓            |
| Fallback: `stale_cache`, `default_value`, `shed`       |           | planned       |         |         | ✓            |
| Edge label                                             |           |               |         |         | ✓            |
| Autoscaler: ceiling and target                         | planned   | planned       | planned |         | ✓            |
| `provenance`: measured and derived                     |           |               | planned |         | ✓            |
| `owners`                                               |           |               |         |         | ✓            |
| Group tags: trust zone, ownership, deployment, logical |           |               |         |         | ✓            |
| Nested groups                                          |           |               |         |         | probe G only |
| Request types: write, fixed rate, other source         |           | planned       |         | planned | ✓            |
| `payloadBytes`, profiles                               |           |               |         |         | ✓            |

Nested groups are in the file format, and no UI makes them (Phase 6). Probe G is their only use.

### The filler design: 18 nodes that reach 9 rules

`filler.design.yaml` is a media and search platform. It has 18 nodes, 20 edges, 7 groups, 5
request types and one profile. It uses 13 of the 19 components. The plan puts the other six in
the feed pair, the checkout pair and the demo.

The filler is plausible on purpose, and it carries one deliberate mistake for each rule that no
other system reaches. For example, the client holds its notification socket on a synchronous edge. So
the headline p50 and p99 at 1× are 15 minutes: that is the case `realtime.held-connection-sync`
exists for. The headline errors are 0.0%, and the cost is 40.5 units.

`kzkt check` reports 13 findings from 9 rules. Probe F shows the same 9 rules.
`breaker.would-be-tripping` does not fire on the filler, because its breaker edge times out
less than 20% of the time. The checkout pair and probe R cover that rule.

## Observations from step 2

| Id  | Kind       | Severity | Story                  | Observation                                                                       |
| --- | ---------- | -------- | ---------------------- | --------------------------------------------------------------------------------- |
| A1  | cannot say | 1        | D1.6, D3.5, O2.1, O4.2 | No setting states a throughput, an error rate, an instance size or a hard limit   |
| A2  | misleads   | 1        | D3.1, O2.2             | A stated service time does not move the throughput ceiling                        |
| A3  | misleads   | 1        | D3.2, O4.1             | A full thread pool or connection pool changes only the status                     |
| A4  | misleads   | 1        | D5.1                   | The advice of `service.blocked-not-busy` is wrong where its finding fires         |
| A5  | misleads   | 1        | D3.2                   | Stream partitions do not limit consumers, and their help says they do             |
| A6  | misleads   | 1        | D3.1                   | The Object Store charges a write at the read limit, and more prefixes do not help |
| A7  | misleads   | 1        | D3.1                   | Cold Storage charges an archive write as a restore, and replicas grow its quota   |
| A8  | misleads   | 1        | D3.2                   | The maximum depth of a queue changes no loss, and its help says it does           |
| A9  | misleads   | 1        | D1.5                   | The partitioning strategy of the NoSQL Store reaches no number                    |
| A10 | misleads   | 1        | D5.1                   | Two single-instance rules fire on managed services                                |
| A11 | misleads   | 1        | D5.1                   | `network.cross-zone-sync-call` fires inside one trust zone                        |
| A12 | misleads   | 1        | D3.2                   | A queue with no consumer reads healthy                                            |
| A13 | cannot say | 2        | D1.4, D5.4             | The edge inspector cannot set `awaited`, a breaker, a fallback, backoff or jitter |
| A14 | cannot say | 2        | O2.1                   | A user cannot mark a figure as measured                                           |
| A15 | cannot say | 2        | D3.5                   | A mesh sidecar cannot follow the replicas of its service                          |
| A16 | defect     | 2        | R5.2                   | `kzkt fmt --check <path>` rewrites the file and exits 0                           |
| A17 | defect     | 2        | D3.3                   | The Cold Storage card shows neither its latency nor its ceiling                   |
| A18 | defect     | 3        | D1.1                   | The client inspector shows a backlog and an autoscaler                            |
| A19 | friction   | 3        | D5.1                   | `network.cross-zone-sync-call` still fires after the user prices the hop          |
| A20 | friction   | 3        | D5.1                   | Four cases where a developer expects a warning have no rule                       |
| A21 | vocabulary | 3        | D1.5                   | "Replicas" means five different things, with one control                          |

**A1. No setting states a throughput, an error rate, an instance size or a hard limit.**

- Reproduction: probe M0, and the board survey.
- Expected: an operator gives the rate, the p50, the p99 and the error rate of each node from a
  dashboard (O2.1). A decision maker gives the rate limit of a payment provider, and the board
  treats it as a hard limit (D1.6). O4.2 sets an error rate on a node.
- Saw: no component has a parameter for `rpsPerReplica` or `errorRate`, although the solver
  reads both. Four components have no numeric parameter at all. No datastore has a latency
  parameter. No setting says that replicas cannot raise a limit, so a user cannot model a
  provider. The SQL Store caveat names "a bigger box" as the repair for writes, and nothing on
  the board states the size of a box.
- Why it matters: on measured figures, every ceiling still rests on the registry. The derivation
  says so (U2 holds), so the board does not overclaim. The operator cannot make it size.

**A2. A stated service time does not move the throughput ceiling.**

- Reproduction: probes M1 and M3. One App Server at 1,000 rps.
- Expected: ten times the work for each request lowers what one replica serves. A pool of 128
  threads holds approximately 1,000 rps at 120 ms. A handler that uses the CPU for that time
  holds far fewer.
- Saw: utilisation stays at 33.3% at 12 ms, at 120 ms and at 1,200 ms. Errors stay at 0% and
  the cost does not change. Only the status changes, to "Waiting". The Worker is the same.
- Why: the ceiling is `rpsPerReplica`, and a parameter cannot change it. The derived parallelism
  grows with the service time instead. The registry refuses a component whose concurrency is
  below `rpsPerReplica × p50` (`MODEL.md` §1.1). A parameter makes the same combination and
  passes no check. `scope-queueing-discipline.md` §3 names the CPU-bound case for registry
  figures. `MODEL.md` §7 does not list the case of a stated figure.

**A3. A full thread pool or connection pool changes only the status.**

- Reproduction: probes M2 and M6. An App Server calls a dependency that takes 200 ms, at
  1,000 rps.
- Expected: 32 threads at approximately 212 ms each serve approximately 150 rps. The rest waits
  in the accept queue. Then it times out, or the server refuses it.
- Saw: with 32, 128 or 1,024 threads, the p99 is 795 ms and the errors are 0.1%. The backlog
  row reads 121 with 128 threads, beside "In queue 0.0 ms". The Load Balancer and the API
  Gateway with 256 connections are the same.
- Known in part: `MODEL.md` §1.3 says that concurrency acts on the status and the backlog
  only. §7 does not list it as a limit, and nothing on the board says it.

**A4. The advice of `service.blocked-not-busy` is wrong where its finding fires.**

- Reproduction: probe M2. The same design with a second replica.
- Expected: more replicas give more threads, so they help a service that waits on a slow
  dependency that has room.
- Saw: the explanation says "adding replicas buys nothing until the downstream service has
  room". In the model, a second replica clears the finding. In a real system it helps too. The
  advice is true only when the dependency saturates.

**A5. Stream partitions do not limit consumers, and their help says they do.**

- Reproduction: probe M18. An Event Stream at 3,000 messages a second, with 8 consumers.
- Expected: the help of "Partitions" says "a thirteenth reader on twelve partitions idles". With
  2 partitions, 2 consumers take all the work at 300%, and 6 wait with nothing to do.
- Saw: 2 partitions and 12 partitions give the same reading, 75% and healthy. Key skew of 0.9
  changes only the append rate of the stream, at 7.5%. The consumer of the hot partition does
  not see it.

**A6. The Object Store charges a write at the read limit, and more prefixes do not help.**

- Reproduction: probe M15.
- Expected: S3 documents at least 5,500 GET and 3,500 PUT requests a second for each prefix.
  Writes scale with prefixes.
- Saw: 3,000 PUT/s on one prefix reads 54.5%, where S3 is at 86%. 3,000 PUT/s on 4 prefixes also
  reads 54.5%. 12,000 PUT/s on 4 prefixes sheds 58.8%, where S3 documents 14,000.
- Why: a datastore charges each write to every replica, because a replica is a copy. On this
  component a replica is a prefix, and the registry says so. The rate is the GET figure, on
  purpose (the registry note). At 5,200 GET/s the store sheds 4.8%, because it refuses from 90%
  of the documented limit.

**A7. Cold Storage charges an archive write as a restore, and replicas grow its quota.**

- Reproduction: probe M16.
- Expected: an archive write is an ordinary PUT. The restore quota is a limit of the account, and
  the caveat says "a quota, not a fleet you can grow".
- Saw: one archive write a second reads 281% and sheds 68%. Ten replicas give ten times the
  restore rate and ten times the cost.

**A8. The maximum depth of a queue changes no loss, and its help says it does.**

- Reproduction: probes M3 and M17. A queue in front of workers that are at 150%.
- Expected: the help says "How much can wait before the queue starts refusing. A deep queue
  trades errors for latency". A small queue refuses sooner. A large queue holds a backlog.
- Saw: depth 100, 100,000 and 10,000,000 give the same reading: the workers shed 36.7%, and the
  queue reads healthy at 5%. Depth changes the latency only when the broker itself saturates.
- Known in part: the loss at the consumer, where a broker holds lag, is `MODEL.md` §7 (no clock)
  and the explanation of `queue.consumer-cannot-keep-up`. The help text of the parameter is new.

**A9. The partitioning strategy of the NoSQL Store reaches no number.**

- Reproduction: probe M12, and `screens/nosql-strategy.png`.
- Expected: the option help of "Range" says "sequential keys create a hot shard".
- Saw: Range, Hash, Round robin and Geographic give the same figures. The parameter has no
  `affects`, and nothing on the board says that. The menu does not show the option help.

**A10. Two single-instance rules fire on managed services.**

- Reproduction: probe G, probe F and `kzkt check` on the filler.
- Expected: S3, SNS, SQS, Glacier and a CDN do not lose data or reads when "one replica" fails.
- Saw: `spof.single-instance-store` fires on the Object Store, the Pub/Sub Topic, Cold Storage
  and the Message Queue at one replica. The registry notes call the queue "a managed broker
  partition". `cache.single-instance` fires on a CDN, which its registry note calls "a fleet
  behind one address".
- ADR-033: "A rule that fires on a configuration with no consequence is a defect."

**A11. `network.cross-zone-sync-call` fires inside one trust zone.**

- Reproduction: probe G. A trust zone holds the app, and a nested group inside it holds the
  store.
- Expected: both nodes are in one trust zone, so no warning.
- Saw: the rule fires. The matcher reads direct membership only. The Phase 6 gate chose that
  "until a rule actually needs to ask that question". This rule needs it. Only a file can make a
  nested group today.

**A12. A queue with no consumer reads healthy.**

- Reproduction: probe G. An app publishes 1,000 messages a second into a queue with nothing
  behind it.
- Expected: the backlog grows until the queue is full, and then the queue refuses.
- Saw: the queue reads healthy at 1.7%, with a backlog of 0. No rule fires.

**A13. The edge inspector cannot set `awaited`, a breaker, a fallback, backoff or jitter.**

- Reproduction: the board survey. The mode menu has two options.
- Expected: D1.4 asks for three kinds of edge, the third a request and reply over a queue. D5.4
  asks for a fallback and a breaker.
- Saw: the solver reads `awaited`, the breaker and the fallback, and probe M21 shows each one
  move the numbers correctly. The hover panel of an edge shows them when a file sets them. Only
  a file can set them.

**A14. A user cannot mark a figure as measured.**

- Reproduction: `param-field.tsx`, and the board survey.
- Expected: O2.1 says that each figure from a dashboard says that it comes from a measurement.
- Saw: the provenance mark shows only when the design says so, and only the two importers write
  `provenance`. A figure that a user types loses the confidence mark of the registry, and it
  gets no provenance mark. The field then shows no mark at all.

**A15. A mesh sidecar cannot follow the replicas of its service.**

- Reproduction: probe M8. One mesh sidecar replica in front of 16 App Server replicas, at
  30,000 rps.
- Expected: a mesh runs one sidecar beside each replica, so it scales with its service.
- Saw: the mesh sidecar saturates at 120% and sheds 18.3%. The user must copy the replica count
  and the autoscaler by hand.

**A16. `kzkt fmt --check <path>` rewrites the file and exits 0.**

- Reproduction: write a design that is not in canonical form. Run `kzkt fmt --check <path>`, and
  run `kzkt fmt <path> --check` on a copy.
- Expected: both forms report, write nothing and exit 1. The usage says "report what would
  change, write nothing". `prettier --check <path>` puts the flag first.
- Saw: the first form prints "Rewrote:", writes the file and exits 0. The second form prints
  "Not in canonical form:" and exits 1. The argument parser reads the path as the value of
  `--check`.

**A17. The Cold Storage card shows neither its latency nor its ceiling.**

- Reproduction: the board survey, and `screens/cold-storage-face.png`.
- Expected: the registry calls the three-minute p50 "deliberately shocking", so that it "makes
  its own argument".
- Saw: the card has no p99 row. `node-figures.ts` hides the p99 of a component whose ceiling
  comes from its slots, and the datastore list has no "held" row to replace it. At 2,000 rps
  the card reads "Saturated >999%", and the 17 minutes show only on the client. The WHY panel
  reads "rpsPerReplica 0 rps", because the formatter rounds 0.36 to 0. Two caveats refer to "the
  figure below" and "the concurrency below", and the inspector shows neither.

**A18. The client inspector shows a backlog and an autoscaler.**

- Reproduction: the board survey, and `screens/client-backlog.png`. Probe F.
- Expected: a client has no capacity and no queue. Its own caveat says so.
- Saw: the inspector reads "Backlog 2" for a client that sends 2,000 rps to a key-value store. On
  the filler it reads 22,757: the in-flight count of the whole design. `node-figures.ts` took
  the same figure off the card for this reason. The inspector also offers "Autoscales with load"
  on a client.

**A19. `network.cross-zone-sync-call` still fires after the user prices the hop.**

- Reproduction: probe G. A synchronous edge across trust zones with a network time of 2 ms.
- Expected: the explanation gives three repairs, and "price the hop" is the first.
- Saw: the finding stays. The two other repairs change the design. This one records a fact, and
  the warning does not accept it.

**A20. Four cases where a developer expects a warning have no rule.**

- Reproduction: probe G.
- Saw: one load balancer, an autoscaler at its ceiling, outbound shares above 100%, and retries
  on writes. The list above under the rule table gives each one, and what already says it. The
  queue with no consumer is A12.

**A21. "Replicas" means five different things, with one control.**

- Reproduction: the registry notes, and the board survey.
- Saw: the card shows the same "Replicas ×1" on each component, and a replica means one of
  five things:
  - a machine, for most components
  - a prefix, for the Object Store
  - a point of presence, for the CDN
  - a broker partition, for the Message Queue
  - a share of a quota, for Cold Storage
- A6, A7 and A10 come from the same mismatch.

**Known limits that step 2 saw and did not report again:**

- No clock. A breaker cannot trip, and a backlog cannot drain (`MODEL.md` §7).
- `queueDepth` is two queues, so A3 shows a backlog beside zero queue time (§1.3).
- Backoff and jitter add no delay (§7).
- The model ignores the staleness of a fallback (§7).
- `payloadBytes` reaches nothing (§6).
- The hit rate is a figure that the user gives (`cache.yaml`).
- The loss of an unawaited publish stays out of the headline. `async.silent-loss` says it
  instead (§7).

## Steps

1. **Personas and journeys.** Write them, then the product owner reviews them.
2. **The mental-model tables, the coverage matrix and the filler design.** Read the 19
   components and the 19 rules from the registry, then check each one on the board. Done on
   2026-09-11.
3. **The decision maker's journeys**, on the two decision pairs. Write the prediction for each
   pair before the board opens.
4. **The operator's journeys**, on the OpenTelemetry demo, which runs on this machine.
5. **The reviewer's journeys**, on a checkout design in a repository. A push to GitHub needs the
   product owner's approval first.
6. **The pass with no knowledge of the code**, on D1 to D3.
7. **Performance**, on the stress designs and on the demo.
8. **Triage.** Give each observation a candidate phase. Add the section on where today's app
   differs to `JOURNEYS.md`.

## Done when

- Each story has a result: holds, partial, fails, or declined.
- Each observation has a reproduction.
- Each decision pair has the audit's prediction, written before the board opened.
- The pass with no knowledge of the code has its observations in this note.
- The coverage matrix has no empty cell, or each empty cell says why.
- The performance table has a median and a worst value for each interactive measure at each
  size, and for the slow run at 250 nodes.
- `ROADMAP.md` names the candidate phases that came from the triage.

## Still open

- **Sign-in on the production build.** The developer sign-in works only when `NODE_ENV` is
  `development`, on purpose. A production build needs a GitHub OAuth app whose callback URL
  matches the port that the build runs on. Another option is a signed-in session that Playwright
  can reuse. Decide at step 7.
- **A GitHub repository for the reviewer, now needed at step 3.** Step 5 pushes to a real
  remote, so the product owner chooses the repository. Step 2 found that the choice cannot wait
  for step 5. The plan builds every design after the first one "as files", and the filler design
  is a file too.
- **A design file enters the app only through a repository with a remote.** The import form
  reads manifests and traces. Nothing reads a `.design.yaml` from the disk. On 2026-09-11 the
  new-design dialog listed no repository, and its message asked for a new sign-in to GitHub.
- **A2 and A3 are solver number moves.** A repair of either one changes numbers in the corpus, so
  it needs the product owner's sign-off. Triage at step 8 gives them a candidate phase, and the
  audit does not repair them.
