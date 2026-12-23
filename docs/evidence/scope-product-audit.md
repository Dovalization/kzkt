# The product audit: three personas, three kinds of system

_Started 2026-09-11. This note holds the scope and the method. The observations follow as the
audit runs._

## Status

The product owner decided the scope on 2026-09-11, and reviewed this plan and the stories in
`docs/reference/JOURNEYS.md` the same day. Step 2 ended on 2026-09-11. It gave the settings
tables, the rule table, the coverage matrix, the filler design and 25 observations, A1 to A25.

Step 3 ended on 2026-09-11. Both decision pairs are on the board, and the board answered each
pair the way the prediction did. One figure of the checkout prediction was wrong, and the board
was right. Each of the 32 stories of the decision maker has a result: 1 holds, 22 are partial
and 9 fail. Step 3 gave 24 observations, A26 to A49.

Step 4 ended on 2026-09-12, on release 3.0.0 of the OpenTelemetry demo. Each of the 26 stories of
the operator has a result but O6.1, which step 7 measures. Of the other 25, 1 holds, 12 are partial
and 12 fail. Step 4 gave thirteen observations, A50 to A62.

Step 5 ended on 2026-09-12. Each of the 18 stories of the reviewer has a result: 1 holds, 10 are
partial and 7 fail. Step 5 gave six observations, A63 to A68. After the tests, the audit closed the
pull request, deleted its branch and reverted the commit on `main`.

Step 6 ended on 2026-09-12. A subagent with no knowledge of the code built option W of the feed
pair in 22 minutes, and found its limit in 7 more. No result of step 3 changed. Step 6 gave twelve
observations, A69 to A80.

On 2026-09-13, the product owner parked the audit at step 7. The journeys of steps 3 to 6 become
Playwright tests first, so that each result can run again. The measurements of step 7 become a
Playwright project on a production build. Two product changes come before them: the import form
reads a design file, and a user can save a design as a file. Step 7 gave one observation, A81,
before it parked.

The same day, both product changes shipped, the journeys became 20 Playwright tests, and the
performance project gave its first measurements. O6.1 fails, and step 7 gave three more
observations, A82 to A84. Step 8 waits for step 7.

On 2026-09-14, the second measurements covered pan and zoom, edit to answer, arrange, the traffic
drag, the headroom ladder and the slow run at 250 nodes. A84 got a reproduction, and step 7 gave two
more observations, A85 and A86. A profile the same day named the work in each long frame: the route
choice for each edge and the Graphics geometry of Pixi.

Later on 2026-09-14, the product owner went through the results in nine themes and took 30
decisions. "Decisions from the review" holds them, and step 8 starts from them.

On 2026-12-06, the browser check of Phase 57.5 gave one more observation, A87. It came after the
triage, so it has no candidate phase. "Observations after the audit" holds it.

On 2026-12-13, the items that later commits repaired got a line that says which commit did it. The
items are A18, A28, A32, A36, A41, A70, A71, A74, A76 and A77.

The product owner chose the repository at step 2, not at step 5. A design file enters the app
only through a repository with a remote, so the audit needed one early. The repository is
private, made on 2026-09-11, and this note calls it the audit repository. The filler design opens on the board
from there.

## Why now

Phase 52 closed on 2026-09-10, and no work is in progress. Each audit before this one examined
one layer of the product:

| Note                        | Dated      | What it examined                           |
| --------------------------- | ---------- | ------------------------------------------ |
| `scope-simulation-audit.md` | 2026-09-01 | The solver, read against its own reasoning |
| `scope-board-ux.md`         | 2026-09-07 | The layout of cards                        |
| `scope-edge-model.md`       | 2026-09-10 | The layout of edges                        |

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

**On the board, the filler agrees with the CLI.** It opens from the audit repository, and
its Issues panel shows the same 13 findings from the same 9 rules as `kzkt check`. So for one
design, the check and the board give the same result, which R5.2 asks for. The board check also
found four observations:

- The file has no layout, so it opens as one row (A24).
- After an arrange, the group panels draw around nodes that are not their members (A22).
- The traffic panel rounds two shares (A23).
- The header puts a label beside the wrong request type (A25).

## Observations from step 2

| Identifier | Kind       | Severity | Story                  | Observation                                                                       |
| ---------- | ---------- | -------- | ---------------------- | --------------------------------------------------------------------------------- |
| A1         | cannot say | 1        | D1.6, D3.5, O2.1, O4.2 | No setting states a throughput, an error rate, an instance size or a hard limit   |
| A2         | misleads   | 1        | D3.1, O2.2             | A stated service time does not move the throughput ceiling                        |
| A3         | misleads   | 1        | D3.2, O4.1             | A full thread pool or connection pool changes only the status                     |
| A4         | misleads   | 1        | D5.1                   | The advice of `service.blocked-not-busy` is wrong where its finding fires         |
| A5         | misleads   | 1        | D3.2                   | Stream partitions do not limit consumers, and their help says they do             |
| A6         | misleads   | 1        | D3.1                   | The Object Store charges a write at the read limit, and more prefixes do not help |
| A7         | misleads   | 1        | D3.1                   | Cold Storage charges an archive write as a restore, and replicas grow its quota   |
| A8         | misleads   | 1        | D3.2                   | The maximum depth of a queue changes no loss, and its help says it does           |
| A9         | misleads   | 1        | D1.5                   | The partitioning strategy of the NoSQL Store reaches no number                    |
| A10        | misleads   | 1        | D5.1                   | Two single-instance rules fire on managed services                                |
| A11        | misleads   | 1        | D5.1                   | `network.cross-zone-sync-call` fires inside one trust zone                        |
| A12        | misleads   | 1        | D3.2                   | A queue with no consumer reads healthy                                            |
| A13        | cannot say | 2        | D1.4, D5.4             | The edge inspector cannot set `awaited`, a breaker, a fallback, backoff or jitter |
| A14        | cannot say | 2        | O2.1                   | A user cannot mark a figure as measured                                           |
| A15        | cannot say | 2        | D3.5                   | A mesh sidecar cannot follow the replicas of its service                          |
| A16        | defect     | 2        | R5.2                   | `kzkt fmt --check <path>` rewrites the file and exits 0                           |
| A17        | defect     | 2        | D3.3                   | The Cold Storage card shows neither its latency nor its ceiling                   |
| A18        | defect     | 3        | D1.1                   | The client inspector shows a backlog and an autoscaler                            |
| A19        | friction   | 3        | D5.1                   | `network.cross-zone-sync-call` still fires after the user prices the hop          |
| A20        | friction   | 3        | D5.1                   | Four cases where a developer expects a warning have no rule                       |
| A21        | vocabulary | 3        | D1.5                   | "Replicas" means five different things, with one control                          |
| A22        | defect     | 2        | O6.4, R6.1             | A group panel draws around nodes that are not its members                         |
| A23        | misleads   | 1        | D2.1, D2.2             | The workload panel rounds a share to a whole percent                              |
| A24        | friction   | 3        | R1.3                   | A design file with no layout opens as one row                                     |
| A25        | friction   | 3        | D2.3                   | The header's "fixed" label sits beside the wrong request type                     |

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
- Repaired in part, added 2026-12-13: Phase 66. An API gateway, a load balancer, a sidecar and a
  third-party API state a rate limit, for all traffic or for each request class. The node refuses
  the requests above it at once and adds no wait. The component Third-party API has fixed
  replicas and no ceiling, so no replica raises its limit, and its latency and error rate are
  params. The size of an instance stays out of the board.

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
  reads "rpsPerReplica 0 rps", because the formatter rounds 0.36 to 0. A33 has the two caveats that refer to figures below them.

**A18. The client inspector shows a backlog and an autoscaler.**

- Reproduction: the board survey, and `screens/client-backlog.png`. Probe F.
- Expected: a client has no capacity and no queue. Its own caveat says so.
- Saw: the inspector reads "Backlog 2" for a client that sends 2,000 rps to a key-value store. On
  the filler it reads 22,757: the in-flight count of the whole design. `node-figures.ts` took
  the same figure off the card for this reason. The inspector also offers "Autoscales with load"
  on a client.
- Repaired, added 2026-12-13: after `4d634d17`, a client card shows no replica stepper, and a press
  on its row does not step it. After `8db3341e`, the inspector of a client shows Sends, P99, Errors
  and In flight, and no backlog or capacity rows. After `69605890`, it shows no autoscale checkbox.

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

**A22. A group panel draws around nodes that are not its members.**

- Reproduction: open `filler` from the audit repository, arrange it, and fit the board.
  `screens/filler-arranged.jpg`.
- Expected: the acceptance of Phase 6 says that the members of a group read as belonging to it.
- Saw: a panel is the box around its members, and arrange places cards by flow, not by group.
  So "Internal network" draws around the client, the CDN and the API gateway, and none of them
  is a member. "Edge" draws around Notifications. A node in two groups sits under two panels
  that cross. At the zoom that fits the board, no panel shows its name. The group inspector
  lists the members correctly.
- Why it matters: `network.cross-zone-sync-call` fires between the client and the CDN, and the
  board draws both of them inside one trust zone.

**A23. The workload panel rounds a share to a whole percent.**

- Reproduction: open the traffic panel on the filler.
- Expected: Presence is 0.5% and Upload is 3.5%, as the file says.
- Saw: Presence reads "1" and Upload reads "4", so the shares on screen add to 101%. The header
  reads 25 and 175 requests a second, which are the true 0.5% and 3.5% of 5,000.
  `workload-panel.tsx` rounds the share with `Math.round`. `edge-panel.tsx` names the same loss
  for a three-way split, and it rounds its own shares to two places.

**A24. A design file with no layout opens as one row.**

- Reproduction: open `filler` from the repository before any arrange. `screens/filler-one-row.png`.
- Expected: a board that a user can read. `FORMAT.md` §6 lets a reader place a node with no
  layout "however it likes". Both importers run the layered layout before they open a design.
- Saw: 18 cards in one row, seven group panels over each other, and edges that cross the whole
  width. One arrange makes the board readable.

**A25. The header's "fixed" label sits beside the wrong request type.**

- Reproduction: the header of the filler. `screens/header-fixed-label.png`.
- Saw: the header reads "0 fixed 1.4k 175". The label "fixed" belongs to Restore, which is the 0.
  It sits next to Search, which is the 1.4k. The fixed rate of Restore, 0.05 a second, reads
  "0". A17 has the same rounding on the ceiling of Cold Storage.

**Known limits that step 2 saw and did not report again:**

- No clock. A breaker cannot trip, and a backlog cannot drain (`MODEL.md` §7).
- `queueDepth` is two queues, so A3 shows a backlog beside zero queue time (§1.3).
- Backoff and jitter add no delay (§7).
- The model ignores the staleness of a fallback (§7).
- `payloadBytes` reaches nothing (§6).
- The hit rate is a figure that the user gives (`cache.yaml`).
- The loss of an unawaited publish stays out of the headline. `async.silent-loss` says it
  instead (§7).

## Step 3: the decision maker, on the two decision pairs

### The feed pair: the prediction, written before the board opened

**The question** is the one in `JOURNEYS.md` §3: "Fan-out on write or on read for the home feed?"
Both options run one workload. At peak, 10,000 requests a second arrive: 98% are timeline reads
and 2% are posts. A post reaches 150 followers on average, and a reader follows 150 accounts on
average.

**Option W, fan-out on write.** A post goes to the post store and to an event stream. Workers read
the followers of the author, and write the post into the timeline of each follower. A timeline
read is one read from the key-value store that holds the timelines.

| Node            | Component       | Replicas | Settings                                                   |
| --------------- | --------------- | -------- | ---------------------------------------------------------- |
| Load balancer   | Load Balancer   | 2        | —                                                          |
| Timeline API    | App Server      | 4        | Autoscaler, ceiling 16. Timeout of 100 ms to the timelines |
| Timelines       | Key-value store | 6        | 3 partitions                                               |
| Post API        | App Server      | 2        | Timeout of 200 ms to the posts. Asynchronous to the log    |
| Posts           | SQL Store       | 2        | —                                                          |
| Post log        | Event Stream    | 3        | —                                                          |
| Fan-out workers | Worker          | 4        | Autoscaler, ceiling 20. Fan-out of 150 to the timelines    |
| Follows         | NoSQL Store     | 3        | —                                                          |

**Option R, fan-out on read.** A post goes to one store, with a shard for each group of authors. A
timeline read gets the list of followed accounts. Then it reads the recent posts of each one
through a cache.

| Node            | Component     | Replicas | Settings                                            |
| --------------- | ------------- | -------- | --------------------------------------------------- |
| Load balancer   | Load Balancer | 2        | —                                                   |
| Timeline API    | App Server    | 4        | Autoscaler, ceiling 16. Fan-out of 150 to the cache |
| Follows         | NoSQL Store   | 3        | —                                                   |
| Recent posts    | Cache         | 3        | Hit rate 0.9. The misses go to the posts by author  |
| Posts by author | NoSQL Store   | 6        | 6 shards                                            |
| Post API        | App Server    | 2        | —                                                   |

**The prediction, 2026-09-11.** The audit did this arithmetic on the registry defaults before the
board opened on either option.

|                      | Option W                                                                                   | Option R, as drawn                                                  |
| -------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Holds 10,000 rps     | Yes                                                                                        | No. Almost every timeline read fails                                |
| First to give way    | Timelines, at 6×. The Timeline API reaches its ceiling of 16 replicas on the same rung     | Recent posts, at 1×                                                 |
| Why                  | At 6×, 1,200 posts a second make 180,000 timeline writes, and each write lands on 2 copies | Each read makes 150 cache reads: 1.47 million a second, for 150,000 |
| Findings at 1×       | None                                                                                       | `fanout.into-loaded-dependency`, `sync.no-timeout-into-saturated`   |
| Findings at 4×       | `fanout.into-loaded-dependency`, with the timelines at 93%                                 | —                                                                   |
| Headline p50 and p99 | 26 ms and 117 ms, from the posts                                                           | —                                                                   |
| Cost at 1×           | 33 units                                                                                   | 35 units                                                            |

The headline figures of option W come from the posts, because the headline takes the largest
value of the request types.

**To hold the peak, option R needs at least 31 cache replicas and 14 post-store replicas.** With
32 and 14, it costs 103 units at 1×, three times as much as option W at the same traffic. Option
R then gives way at 1.5×, and option W holds to 4×. So the audit predicts that option W is the
answer, and that the board says so.

### The feed pair: option W on the board matches the prediction

The audit built option W by hand, in the audit repository as
`home-feed-fan-out-on-write.design.yaml`. It used the palette, the pull from a port and the
inspector, and it typed no file. The app committed and pushed the design as `0654f43`.
`testbeds/product-audit/solve-design-file.ts` solves the same file with no board.

| Figure             | Predicted                                                | On the board                                                                    | The same file, with no board |
| ------------------ | -------------------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------- |
| Timeline API at 1× | 5 replicas, 65%                                          | 5 replicas, 65%                                                                 | 5 replicas, 65.3%            |
| Timelines at 1×    | 23%                                                      | 23%                                                                             | 23.3%                        |
| Headline p99 at 1× | 117 ms                                                   | 117 ms                                                                          | 117.0 ms                     |
| Headline p50 at 1× | 26 ms                                                    | Not on the board (A28)                                                          | 26.0 ms                      |
| Cost at 1×         | 33 units                                                 | Not on the board as a total (A27)                                               | 33.20 units                  |
| Findings at 1×     | None                                                     | None                                                                            | None                         |
| At 4×              | Timelines at 93%, and `fanout.into-loaded-dependency`    | Timelines at 93%, the Timeline API at 16 replicas and 82%, and the same finding | —                            |
| First to give way  | Timelines at 6×, 135%. The Timeline API on the same rung | Timelines at 6×, 135%. The Timeline API at 6×, 123%                             | —                            |
| Next               | The load balancer and the posts at 12×                   | The Load Balancer saturates at 12×. The posts start to shed at 12×              | —                            |

**Each figure matches the prediction.** On option W, the board reasons correctly on the registry
defaults, which is the claim that the decision maker tests. The board does not show two of the
predicted figures: the headline p50 and the cost of the design. The solve of the same file gives
both, and both match.

The headline takes its p50 and its p99 from the posts, as predicted. The timeline reads have a
p50 of 15.0 ms and a p99 of 57.1 ms. The posts have 26.0 ms and 117.0 ms. The board shows only
the 117 ms.

### The feed pair: option R, and the answer to the question

There is no copy of a design in the app, so the audit made option R on a branch of option W,
`fan-out-on-read` (A37). It changed the title, deleted the four nodes of the write path, and
added the cache and the posts by author by hand. The app committed it as `8a9fee2`, as drawn.
Then the audit gave the cache 32 replicas and the posts by author 14, and the app committed that
as `85f040e`.

| Figure                    | Predicted                             | On the board                                        | The same file, with no board |
| ------------------------- | ------------------------------------- | --------------------------------------------------- | ---------------------------- |
| As drawn: recent posts    | 980%, and the first to give way at 1× | 980%, 1.5M of 150k rps, the first to give way at 1× | 980.0%                       |
| As drawn: headline errors | Almost every timeline read fails      | 98%                                                 | 98.0%                        |
| As drawn: findings        | The two predicted                     | The two predicted, and `cache.on-write-path` (A34)  | The same three               |
| As drawn: cost            | 35 units                              | Not on the board (A27)                              | 35.05 units                  |
| Sized: recent posts       | 32 replicas, 92%                      | 32 replicas, 92%                                    | 91.9%                        |
| Sized: posts by author    | 14 replicas, 87.5%                    | 14 replicas, 88%                                    | 87.8%                        |
| Sized: first to give way  | Recent posts, at 1.5×                 | Recent posts at 1.5×, 138%. Posts by author at 1.5× | —                            |
| Sized: cost               | 103 units                             | Not on the board (A27)                              | 102.90 units                 |

**The board answers the question the way the prediction did.** Option W holds to 4× at 33 units.
Option R needs 32 cache replicas and 14 store replicas to hold 1×. It then costs 103 units, three
times as much, and it gives way at 1.5×. Each figure that the board shows matches the
prediction. The only surprise is a false finding, A34.

What the board does not do is compare the two. The audit read each option on its own branch, and
added up the costs with the solve of each file (A27, A37).

### The checkout pair: the prediction, written before the board opened

**The question** is the last one in `JOURNEYS.md` §3: "Call the payment provider synchronously,
or through a queue?" Both options run one workload. At peak, 1,000 requests a second arrive:
30% are checkouts, which write, and 70% are order status reads.

**No component models a payment provider**, which A1 records. Both options use the same stand-in
instead. The stand-in is an App Server with a service time of 300 ms at p50 and 1,200 ms at
p99. The stand-in has 10 replicas, so its threads are not the limit. Its 10 units of cost are not a real price.

| Node             | Option S, synchronous                                        | Option Q, through a queue                                  |
| ---------------- | ------------------------------------------------------------ | ---------------------------------------------------------- |
| API gateway      | API Gateway, 2 replicas                                      | The same                                                   |
| Checkout API     | App Server, 4 replicas, autoscaler ceiling 16                | The same                                                   |
| Orders           | SQL Store, 2 replicas. The checkout writes, the status reads | The same, and the payment worker writes the payment status |
| Payments         | App Server, 2 replicas, called with a timeout of 3,000 ms    | —                                                          |
| Payment requests | —                                                            | Message Queue, 2 replicas, asynchronous from the checkout  |
| Payment worker   | —                                                            | Worker, 4 replicas, autoscaler ceiling 20                  |
| Provider         | The stand-in. Timeout 2,500 ms, 2 attempts                   | The same, called by the worker                             |

**The prediction, 2026-09-11.** The audit did this arithmetic on the registry defaults before the
board opened on either option. A real system and the model differ on one point, which A3 records:
a full thread pool. The table gives both where they differ.

|                       | Option S                                                                                                                            | Option Q                                                                                                       |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Holds 1,000 rps       | Yes                                                                                                                                 | Yes                                                                                                            |
| Checkout p50 and p99  | 330 ms and 1,310 ms. The provider is on the path                                                                                    | 30 ms and 129 ms. The provider is off the path                                                                 |
| Order status p50, p99 | 24 ms and 97 ms                                                                                                                     | The same                                                                                                       |
| Orders at 1×          | 24%                                                                                                                                 | 39%, because each payment writes its status back                                                               |
| First to give way     | Payments. Its 256 threads wait 372 ms each, so they fill at 2.3×. A real system then times out, and the board shows "Waiting" at 3× | Orders, at 3×, 116%. The payment worker also fills its 256 threads at 2.0×, and the board shows it at 2× or 3× |
| Next                  | Orders at 4×, 95%, shedding. The Checkout API fills its threads at 3.9×, and the board shows it at 4×                               | —                                                                                                              |
| Findings at 1×        | None                                                                                                                                | None                                                                                                           |
| Findings at 3×        | `service.blocked-not-busy` on Payments                                                                                              | `service.blocked-not-busy` on the worker. `sync.no-timeout-into-saturated` on both edges into orders           |
| Cost at 1×            | 20.7 units, 10 of them for the stand-in                                                                                             | 24.7 units, 10 of them for the stand-in                                                                        |

So the audit predicts that both options hold the peak, and that option Q answers a checkout ten
times faster. Option Q moves load onto the orders store, which gives way one rung earlier.

The two options are files, `checkout-sync.design.yaml` and `checkout-queued.design.yaml`. They are
in the audit repository and in `docs/evidence/testbeds/product-audit/`.

### The checkout pair: on the board, and the one figure the prediction got wrong

The audit wrote both options as files, pushed them as `d088f7f`, and opened each one on the board.

| Figure                   | Predicted                                  | On the board                                              | The same file, with no board     |
| ------------------------ | ------------------------------------------ | --------------------------------------------------------- | -------------------------------- |
| S: checkout p50 and p99  | 330 ms and 1,310 ms                        | p99 1.3 s. No p50 (A28)                                   | 330.4 ms and 1,307.3 ms          |
| S: orders at 1×          | 24%                                        | 24%                                                       | —                                |
| S: first to give way     | Payments at 3×, "Waiting"                  | Payments starts queueing at 3×, 15%                       | `service.blocked-not-busy` at 3× |
| S: next                  | Orders at 4×, 95%. The Checkout API at 4×  | Orders starts shedding at 4×, 95%. The Checkout API at 4× | 5.4% errors at 4×                |
| S: the provider stand-in | Its threads fill at 12×                    | Starts queueing at 12×                                    | —                                |
| Q: checkout p50 and p99  | 30 ms and 129 ms                           | p99 129 ms. No p50 (A28)                                  | 30.0 ms and 129.0 ms             |
| Q: orders at 1×          | 39%                                        | 39%                                                       | —                                |
| Q: first to give way     | Orders at 3×, 116%. The worker at 2× or 3× | Orders saturates at 3×, 116%. The worker at 3×            | 22.6% errors at 3×               |
| Q: the Checkout API      | Its threads never fill below 16×           | Starts queueing at 3×, 25%                                | —                                |
| Cost at 1×               | S 20.7 units, Q 24.7 units                 | Not on the board (A27)                                    | 20.70 and 24.70 units            |
| Findings at 1×           | None on either                             | None on either                                            | None on either                   |

**The prediction was wrong on one figure, and the board was right.** At 3× in option Q, the
orders store saturates and its latency rises to its full queue. The Checkout API waits on orders,
so its threads hold each request longer and fill at 3×. The arithmetic on paper counted the
threads of the Checkout API at the latency of a healthy store. The board exists to show that cascade, and the audit missed it.

**The board answers the question the way the prediction did.** Both options hold 1,000 rps.
Option Q answers a checkout ten times faster, at 20% more cost. Option Q gives way one rung earlier, on the orders store, because each payment writes its status back. The decision maker learns what
to size next in each option: the payments threads in S, and the orders store in Q.

### The decision maker's 32 stories: one result for each

Each story in `JOURNEYS.md` §3 gets one result. The build and the solve of the two pairs tested
most of D1 to D4. The audit tested the other stories on `checkout-sync` and in the code, on
2026-09-11. A result cites the observations that decide it.

| Result   | Count | Stories                                                                                                  |
| -------- | ----- | -------------------------------------------------------------------------------------------------------- |
| holds    | 1     | D5.2                                                                                                     |
| partial  | 22    | D1.1, D1.2, D1.4, D1.5, D2.1 to D2.4, D3.1 to D3.5, D3.7, D4.1, D4.2, D4.4, D4.6, D5.1, D5.4, D6.2, D6.3 |
| fails    | 9     | D1.3, D1.6, D2.5, D3.6, D4.3, D4.5, D4.7, D5.3, D6.1                                                     |
| declined | 0     | —                                                                                                        |

| Story | Result  | What decides the result                                                                                                                                                                                                  |
| ----- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1.1  | partial | A design starts in this browser with only a name, before the user connects a repository. No control on the board opens the palette (A44). Step 6 timed the first session: 69 seconds to a figure, 22 minutes to a design |
| D1.2  | partial | The first component that the user places shows its figures. The new-design dialog offers no starter (A30, A32)                                                                                                           |
| D1.3  | fails   | No product name finds a component. The palette says so when nothing matches (A41)                                                                                                                                        |
| D1.4  | partial | A pull from a port opens the palette. The edge inspector holds the mode, the timeout and the retries. Only a file makes an awaited edge (A13, A31)                                                                       |
| D1.5  | partial | The inspector marks each figure that rests on a rule of thumb, and each component has caveats (A9, A21, A33)                                                                                                             |
| D1.6  | fails   | No setting gives a rate limit or an error rate. The checkout pair used an App Server as a stand-in (A1)                                                                                                                  |
| D2.1  | partial | The header takes the rate and the split, and the board follows in the same step. The panel rounds a share (A23)                                                                                                          |
| D2.2  | partial | Each request type has a name, a share, a kind and a path of its own (A23, A29)                                                                                                                                           |
| D2.3  | partial | The traffic multiplier does not scale a fixed rate (`workload.ts`). The header puts the "fixed" label on the wrong request type (A25)                                                                                    |
| D2.4  | partial | The fan-out and the share of an edge work. The user gives the hit rate, and it does not change with the size of the data (a known limit, `cache.yaml`)                                                                   |
| D2.5  | fails   | `payloadBytes` reaches no number (`MODEL.md` §6)                                                                                                                                                                         |
| D3.1  | partial | "What breaks first?" names the first nodes to give way, and their rungs. Its summary names the wrong rung (A26)                                                                                                          |
| D3.2  | partial | Each node says its state in words (A3, A5, A8, A12, A40)                                                                                                                                                                 |
| D3.3  | partial | Each edge shows the p50 and the p99 that its caller waits. The header shows one p99 (A17, A28, A40)                                                                                                                      |
| D3.4  | partial | The WHY panel shows the equation and its terms, and marks the soft terms (A29)                                                                                                                                           |
| D3.5  | partial | Replicas and the autoscaler move the capacity and the cost in one step (A1, A2, A15, A36)                                                                                                                                |
| D3.6  | fails   | Only a scenario has objectives (A45)                                                                                                                                                                                     |
| D3.7  | partial | An edge takes a network time, shows "same rack" when it has none, and spends it inside the timeout. No setting puts a node in a zone or a region (A11, A19)                                                              |
| D4.1  | partial | A branch is the only copy of an option (A37)                                                                                                                                                                             |
| D4.2  | partial | Each option opens at 1×. Each branch holds its own workload, and nothing compares them (A37)                                                                                                                             |
| D4.3  | fails   | Nothing puts two options side by side (A37)                                                                                                                                                                              |
| D4.4  | partial | The History panel lists the changes of one commit against its parent, and leaves out the layout. It names a changed edge setting without its values (`describe-changes.ts`)                                              |
| D4.5  | fails   | The board gives no total cost (A27). The cost rate is a field of a scenario only                                                                                                                                         |
| D4.6  | partial | "What breaks?" stops all the replicas of a node, not one. Only stores and caches get a warning at one replica (A10, A20, A43)                                                                                            |
| D4.7  | fails   | Nothing says which default the answer depends on most (A49)                                                                                                                                                              |
| D5.1  | partial | Each warning names its node or edge, and its explanation says why. Some fire with no risk, and one stays silent on a risk (A4, A10, A11, A34, A42)                                                                       |
| D5.2  | holds   | The fix preview shows the change and three figures before and after. One undo reverts the fix                                                                                                                            |
| D5.3  | fails   | The board cannot accept a risk (A46)                                                                                                                                                                                     |
| D5.4  | partial | A retry with no timeout gets a warning, with one gap (A42). Each edge shows the load that its retries add. A fallback and a breaker are in the file only (A13)                                                           |
| D6.1  | fails   | The board has no way to copy its figures (A47)                                                                                                                                                                           |
| D6.2  | partial | The reviewer rebuilds nothing. The link opens the last version on the branch, at 1× (A48)                                                                                                                                |
| D6.3  | partial | The inspector marks the soft figures, and the edge inspector says what the model leaves out. No evidence collects them (A47)                                                                                             |

**D5.2 holds, and the audit tested it on the board.** On `checkout-sync`, the audit cleared both
timeouts of Payments → Payment provider, an edge with 2 attempts. `retry.without-timeout` fired.
The Fix button on its row opened the fix preview (`screens/fix-preview-retry-timeout.jpg`).

The preview said that the fix sets the timeout to 2,400 ms, twice the p99 of the provider. The
preview showed the p99, the errors and the served requests before and after, and none of them
moved. The fix set 2,400 ms on both request types, and the warning cleared. One undo gave back
the two empty timeouts and the warning. Two more undos gave back the committed file, with no
change on the branch.

**D4.6 on the board.** "What breaks?" on Payments stops both of its replicas
(`screens/what-breaks-payments.jpg`). The checkout requests then fail: the Checkout API, the
gateway and the shoppers each show +30.0% errors. The story asks for one lost replica, and no
control asks that question. The − control on the card removes one replica, and the board solves
again in the same step.

## Observations from step 3

| Identifier | Kind       | Severity | Story      | Observation                                                                             |
| ---------- | ---------- | -------- | ---------- | --------------------------------------------------------------------------------------- |
| A26        | misleads   | 1        | D3.1       | "Holds to 6×" names the rung where the design gives way                                 |
| A27        | friction   | 2        | D4.5       | The board shows no cost for the whole design                                            |
| A28        | friction   | 2        | D3.3       | The header shows one p99, and no p50 or latency for a request type                      |
| A29        | vocabulary | 3        | D2.2, D3.4 | The derivation names a request type by its identifier                                   |
| A30        | vocabulary | 3        | D1.2       | The new-design dialog describes the file format from before `@2`                        |
| A31        | friction   | 3        | D1.4       | A pull from a port does not put the card where the pull ends                            |
| A32        | friction   | 3        | D1.2       | The inspector keeps its scroll position when the selection changes                      |
| A33        | vocabulary | 3        | D1.5       | Caveats refer to figures "below" them, and the inspector shows none below them          |
| A34        | misleads   | 1        | D5.1       | `cache.on-write-path` fires on an edge that no write reaches                            |
| A35        | defect     | 2        | R3.2       | The draft commit message lists changes that the parent commit already has               |
| A36        | friction   | 3        | D3.5       | The card changes replicas one at a time                                                 |
| A37        | friction   | 2        | D4.1, D4.3 | The app has no copy of a design, and no comparison of two options                       |
| A38        | defect     | 2        | R1.3       | The client of a new design has no saved position, so a reload can move it under a card  |
| A39        | friction   | 2        | R1.3       | A design that another person pushed is not in the app until a design opens and syncs    |
| A40        | misleads   | 1        | D3.2, D3.3 | A queue or a stream shows the latency of its consumer as its own p99                    |
| A41        | vocabulary | 2        | D1.3       | The palette finds no component by the name of a product                                 |
| A42        | misleads   | 1        | D5.1, D5.4 | A timeout on a request type that never reaches an edge silences `retry.without-timeout` |
| A43        | defect     | 3        | D4.6       | "Takes with it" cuts the name of a node to one letter                                   |
| A44        | friction   | 2        | D1.1       | No control on the board opens the palette, and the legend omits its shortcut            |
| A45        | cannot say | 2        | D3.6, R5   | A user cannot give an objective to their own design                                     |
| A46        | cannot say | 2        | D5.3       | The board cannot accept a risk                                                          |
| A47        | friction   | 2        | D6.1, R2   | The board has no way to copy its figures                                                |
| A48        | friction   | 2        | D6.2, R2   | A link opens the last version on a branch, at 1×                                        |
| A49        | cannot say | 2        | D4.7       | The board does not say which default the answer depends on most                         |

**A26. "Holds to 6×" names the rung where the design gives way.**

- Reproduction: option W. Open the traffic panel and press "What breaks first?".
  `screens/feed-w-breaking-points.png`.
- Expected: the design holds at 4× and gives way at 6×. So the summary says 4×, or it says that
  the design gives way at 6×.
- Saw: the summary reads "Holds to 6×". The rows under it say that Timelines saturates at 6×, at
  135%, and that the Timeline API saturates at 123%. `headroom.tsx` writes "Holds to" before the
  first rung where a node gives way.
- Why it matters: a decision maker copies "holds to 6×" into a design document. It claims one
  rung more than the model says.
- Option R shows the same wording at its worst. As drawn, it reads "Holds to 1×" with 98% of
  the requests failing at 1× (`screens/feed-r-breaking-points.png`).

**A27. The board shows no cost for the whole design.**

- Reproduction: option W. The header, the inspector and the traffic panel.
  `screens/header-p99-only.png`.
- Expected: D4.5 asks for the cost of each option at the same traffic.
- Saw: each node shows its own cost in the inspector. No surface shows the sum, so the user adds
  nine figures by hand. The solver gives the sum in `SolveResult.system.costUnits`, and only the
  scenario log shows it.

**A28. The header shows one p99, and no p50 or latency for a request type.**

- Reproduction: option W. `screens/header-p99-only.png`. The solve of the same file.
- Expected: D3.3 asks for the p50 and the p99 of each request type.
- Saw: the header shows one p99, the largest of the request types. On option W that is the p99
  of the posts, which are 2% of the traffic. The timeline reads have a p99 of 57.1 ms, and nothing
  on the board says so. No surface shows a p50 for the design or for a request type. An edge
  shows the p50 and the p99 that its caller waits, which is the workaround.
- Repaired in part, added 2026-12-13: after `1bbe8d53`, the header gives the p99 of the slowest
  request type, and the p50 as well while no errors show. It names the type when the workload has
  more than one. After `38dcf8df`, the
  bar stays on one row as it narrows. Below 1,352 px it drops the words "Slowest" and the
  name of the type. Below 1,129 px it drops "of the … answered". The tooltip of the
  readings still names the type. It also says that the p99 counts only the answered requests.
  Still open: the header does not show the pair of the other types. The traffic panel does.
- Changed 2026-12-15: the header gives the p50 while errors show too, so a calm row and an
  overloaded row have one shape. While errors show, the bar drops "Slowest" and the name of the
  type below 1,466 px, and "of the … answered" below 1,243 px. Below 1,129 px it drops the p50, on
  both rows. The tooltip says that the p50 and the p99 count only the answered requests.

**A29. The derivation names a request type by its identifier.**

- Reproduction: option W. The WHY panels of Timelines and Follows.
  `screens/segment-identifier-in-derivation.png`.
- Saw: "Where it came from" lists "segment-1" and "default". The user named the two request types
  "Posts" and "Timeline reads", and the traffic panel made the two identifiers. `derivation-panel.tsx`
  prints `segmentId` and does not look up the label.

**A30. The new-design dialog describes the file format from before `@2`.**

- Reproduction: "New design" in the audit repository. `screens/new-design-dialog.png`.
- Saw: "Committed to main as home-feed-fan-out-on-write.design.yaml, beside its layout and
  workload." From `@2`, the layout and the workload are inside that one file (`FORMAT.md` §1).

**A31. A pull from a port does not put the card where the pull ends.**

- Reproduction: select a card, pull from a port to an empty place, and choose a component.
  `screens/palette-carry.jpg`.
- Expected: PLACEMENT N2 says that the board "puts it where I let go".
- Saw: the palette opens at the end of the pull. Then the chosen card follows the pointer, and
  the next click puts it down. ADR-038 made each placement from the palette a carry. PLACEMENT
  §9 lists N2 as fixed, and it does not name this difference.

**A32. The inspector keeps its scroll position when the selection changes.**

- Reproduction: scroll the inspector of Timelines down to its derivation, then click Posts.
  `screens/inspector-keeps-scroll.jpg`.
- Saw: the inspector of Posts opens at the same scroll, so its name, its fleet and its readings
  are above the view. During the build, the audit typed a name into a field that was not on
  screen, and the name went nowhere.
- Repaired, added 2026-12-13: after `aca5574d`, a new selection opens the inspector at its top.
  After `013d13e7`, placing a card puts the focus in its name field, so a name goes to the field
  that the user sees. After `d0c365cb`, a fade at the foot of the inspector shows that more lies
  below.

**A33. Caveats refer to figures "below" them, and the inspector shows none below them.**

- Reproduction: the inspectors of Cold Storage and the SQL Store.
  `screens/inspector-keeps-scroll.jpg` shows the SQL Store.
- Saw: the caveats are the last section of the inspector. The SQL Store says that "the extra
  latency below" pays for joins. Cold Storage says "the figure below is MINUTES" and "the
  concurrency below is a quota". The figures that they refer to are above them, or not in the
  inspector at all. A contributor wrote each caveat for the YAML file, where the capacity block comes
  after it.

**A34. `cache.on-write-path` fires on an edge that no write reaches.**

- Reproduction: option R, as drawn and as sized. The Issues panel, and the solve of the same file.
  `screens/feed-r-issues.jpg`.
- Expected: no warning. Only timeline reads reach the Timeline API, so the edge into the cache
  carries no write. Its inspector says that it carries 1.5M rps of timeline reads.
- Saw: the rule says "This edge carries write traffic into a cache". `carriesKind` in
  `predicates.ts` reads an edge with no `carries` as one that carries each request type in the
  workload. So the posts count, although none of them reach it.
- ADR-033: "A rule that fires on a configuration with no consequence is a defect." Its own example
  is this rule, on a write at a share of 0.

**A35. The draft commit message lists changes that the parent commit already has.**

- Reproduction: commit option W on `main`, make a branch, change it, and open the commit form.
- Expected: the message describes the change in the commit, which R3 asks a reviewer to read.
- Saw: the first commit on the branch, `8a9fee2`, is "59 changes". Its body starts with "added Load
  Balancer" and the other 40 changes that `main` already has as `0654f43`. The next commit,
  `85f040e`, is "96 changes" with 98 lines of body, and its diff changes two numbers. Each click
  on "+" is a change of its own. The subject is `${lines.length} changes` whenever there is more
  than one line (`commit-message.ts`).

**A36. The card changes replicas one at a time.**

- Reproduction: size option R. The cache goes from 3 to 32 replicas, and the store from 6 to 14.
- Saw: 37 clicks on "+". The inspector has no replica field, and the card has no field to type
  into.
- Repaired, added 2026-12-13: after `aca5574d`, "Replicas" is a number field. After `22343ab8`, a number field puts the stored figure back on blur, trims a paste, and
  steps along the grid of its step. After `4d634d17`, a client card has no replica stepper.

**A37. The app has no copy of a design, and no comparison of two options.**

- Reproduction: the feed pair.
- Expected: D4.1 copies an option under its own name. D4.3 puts the figures of two options side by
  side.
- Saw: the app offers a branch, which copies the whole repository. The file keeps its path, so
  the two options are one design on two branches. No surface shows the figures of two branches
  together. Each branch holds its own copy of the workload, so D4.2 has no check either. The
  audit switched branches and wrote the figures down.

**A38. The client of a new design has no saved position, so a reload can move it under a card.**

- Reproduction: create a design, build on it, commit, and open it again. Here the audit switched
  from the branch back to `main`. `screens/client-under-load-balancer.png`.
- Expected: each card stays where the user left it (PLACEMENT N1).
- Saw: the client sits under the Load Balancer. `createSeedDesign` writes no `layout` entry for the
  client, so the board places it with `fallbackPosition(index)`. The index is the place of the
  client in the node list, and the file sorts that list by identifier. So the client moves from
  the first place to the second, 240 units to the right, where the Load Balancer is.
- ADR-038 refuses an overlap at the gesture. This overlap arrives with no gesture.

**A39. A design that another person pushed is not in the app until a design opens and syncs.**

- Reproduction: push a design to the audit repository from outside the app, here `d088f7f`
  with the two checkout files. Open the repository in the app, and open the link to one of them.
  `screens/sync-took-newer-version.jpg`.
- Expected: R1.3 says that a link to a design opens it for each member of the team who can read
  the repository.
- Saw: the repository page lists only the two older designs. The link to `checkout-sync` says
  "<repository> has no design called checkout-sync on this branch". It suggests that the design is on another branch, or that the link is old. The repository page has no control
  to fetch. The audit opened another design and pressed "Check main against the repository",
  which said "Took the repository's newer version". After that, the link worked.

**A40. A queue or a stream shows the latency of its consumer as its own p99.**

- Reproduction: option Q of the checkout pair, and option W of the feed pair.
  `screens/checkout-q-board.jpg`.
- Expected: a broker accepts a message and does not wait for its consumer. So the p99 of a
  queue is the time to accept a message, or the time that a message waits. The registry gives
  15 ms to accept one.
- Saw: the Payment requests card reads a p99 of 1.4 seconds. The figure is the work of the
  payment worker and the provider. The worker card shows the same wait in its Waiting row, at
  1.2 seconds. The Post log of option W reads 256 ms, although an append takes 18 ms to finish.
  The edge from a queue or a stream to its consumer starts synchronous, because the consumer
  declares no inbound mode. So the solver adds the consumer to the latency of the queue.
- Why it matters: an operator who reads 1.4 s on a queue looks for a backlog that is not there.

**A41. The palette finds no component by the name of a product.**

- Reproduction: `checkout-sync`. Press Cmd+Shift+P, and type each name that D1.3 lists.
  `screens/palette-no-product-names.jpg`.
- Expected: "Postgres" offers the SQL Store, and "Kafka" offers the Event Stream.
- Saw: "No component matches." for Postgres, Redis, Kafka, SQS, Nginx, S3 and Elasticsearch.
  "SQL" offers the SQL Store and the NoSQL Store. The palette searches the name and the category
  of each component (`rowValue` in `component-palette.tsx`).
- The registry names six of the seven products, in the confidence notes of 12 components. The
  confidence mark shows the tier and one fixed sentence, and not the note (`confidence-mark.tsx`).
  So no surface shows a product name. No note names SQS.
- The palette also keeps its last search when it opens again. So the user must select the old
  text before each new search.
- Repaired, added 2026-12-13: after `ec067304`, the palette matches the products that each
  component lists. After `1d52add1`, the port of a client suggests the CDN and the cache. After `a24e0619`, a
  search lists the best match first, so Return takes it. A search for "CDN" from a client no
  longer puts the load balancer first.

**A42. A timeout on a request type that never reaches an edge silences `retry.without-timeout`.**

- Reproduction: `checkout-sync`. Select Payments → Payment provider, which makes 2 attempts.
  Clear "Timeout (ms) · Checkout", then clear "Timeout (ms) · Order status".
- Expected: a warning after the first step. Only checkout requests reach the edge, 300 a second,
  and they now retry with no timeout.
- Saw: after the first step, the Issues panel says "Nothing to report". After the second step,
  the rule fires. The rule asks if the edge declares a timeout for any request type (`declares`
  in `predicates.ts`). The edge declares no `carries`, so its inspector gives a field to each
  request type in the workload. No order status request reaches Payments.
- A solve of the committed file with the same two changes gives the same results.
- A34 has the same cause, in the other direction. A rule reads the settings of an edge, and not
  the traffic that the solve puts on the edge.

**A43. "Takes with it" cuts the name of a node to one letter.**

- Reproduction: `checkout-sync`. Select Payments, and press "What breaks?".
  `screens/what-breaks-payments.jpg`.
- Saw: the last row reads "P… Healthy → Idle · -0.0% errors", for the Payment provider. The
  status change takes the width of the row, and the name gets the rest. The row also shows a
  negative zero.

**A44. No control on the board opens the palette, and the legend omits its shortcut.**

- Reproduction: the toolbar of any design, and the legend behind the help button.
  `screens/legend-shortcuts.jpg`.
- Expected: D1.1 needs no documentation, so a first user finds how to add a component.
- Saw: the toolbar controls the flow animation, the layout, the board settings, the frame, the
  traffic, the inspector and git. None of them opens the palette. Three gestures open it:
  Cmd+Shift+P, a right-click on the board, and a pull from a port. The legend lists four
  shortcuts, and Cmd+Shift+P is not one of them.
- Step 6, the pass with no knowledge of the code, tests if a first user finds one of the three.

**A45. A user cannot give an objective to their own design.**

- Reproduction: any design in a repository. The code: `scenario-log.tsx` and
  `packages/kzkt/src/cli/config.ts`.
- Expected: D3.6 gives a p99 for a request type, or an availability for the design. The board
  then says the highest multiplier that meets each one.
- Saw: only a scenario has objectives, and its log grades them against the solve. A design in a
  repository has no place for one. `kzkt.config.yaml` holds `failOn`, `ignore` and
  `gateProfiles`, and no objective. So the CI gate of R5 has no objective to check.

**A46. The board cannot accept a risk.**

- Reproduction: any finding in the Issues panel. The code: `packages/kzkt/src/cli/config.ts`.
- Expected: D5.3 accepts a risk on one node or one edge, with a reason that stays with the
  design.
- Saw: the Issues panel has no control that accepts a finding. `kzkt.config.yaml` has `ignore`,
  a list of rules that `kzkt check` does not fail on. The list is for the whole repository, and
  it has no reason. The app does not read the file, so a rule that the gate ignores stays on the
  board.

**A47. The board has no way to copy its figures.**

- Reproduction: the step-3 tables of this note.
- Expected: D6.1 copies the main figures of each option as a table.
- Saw: no surface copies a figure or a table, and no code in `src/` uses the clipboard. The
  audit typed each figure of the step-3 tables by hand.

**A48. A link opens the last version on a branch, at 1×.**

- Reproduction: the link to `checkout-sync`. The code: `src/app/scenes.ts` and
  `src/board/store.ts`.
- Expected: D6.2 opens the exact version that the decision maker measured, at the same
  multiplier.
- Saw: the address names a repository, a design and a branch, and no commit. The traffic
  multiplier is state of the board, not of the design. So the file does not hold it, and the
  address does not carry it. After a new commit, the link opens the new version. The History
  panel shows the changes and the figures of a past commit. It has no control that opens that
  commit on the board.

**A49. The board does not say which default the answer depends on most.**

- Reproduction: the feed pair and the checkout pair.
- Expected: D4.7 names the defaults that move the result most. It also says if a realistic
  change to one of them reverses the decision.
- Saw: no surface changes a default and reports the effect. The inspector marks each figure that
  rests on a rule of thumb. The throughput of 14 of the 16 components that state one is a rule
  of thumb (`confidence-mark.tsx`). The mark does not say which of them the answer depends on.

## Step 4: the operator, on the OpenTelemetry demo

### The demo, and how the audit runs it

The audit runs release 3.0.0 of `open-telemetry/opentelemetry-demo` on this machine. The run
uses three of its compose layers: the core services, the Kafka group and the observability stack.
`.env.override` pins the image tag to `3.0.0`, because `.env` gives `latest`. One change adds a
`file` exporter to the collector of the demo, so each trace also goes to a file as OTLP JSON
(`compose.extras.yaml` and `otelcol-config-extras.yml`). That file is the input of O1.2.

The OpenSearch image stalled three times through the proxy of Docker Desktop. So the audit starts
the demo without OpenSearch. `compose.extras.yaml` puts it in a profile that the audit never
selects, and the collector then waits for Jaeger and the OpAMP server only. OpenSearch only stores
the logs of the demo, and the audit reads no log.

The manifests of O1.1 come from the Helm chart of the same release, `opentelemetry-demo-0.41.1`.
Helm is not on this machine, so the audit used the rendered example that the chart repository
ships, `examples/default/rendered/`. Its files, joined, make one manifest set of 92 objects, in
the shape of `helm template` output.

The load generator is k6, with 5 users in a loop and 1 browser user. Each user does one task, then
waits 1 to 10 seconds. Of 29 draws, 10 browse a product, 3 get recommendations, 3 get ads, 3 view
the cart and 2 add to the cart. One loads the home page, one checks out one item, one checks out
several, and 5 go to `floodHome` (`src/load-generator/script.js`).

### O1.1: the prediction, written before the board opened

The audit read the importer in `kubernetes-import/` and the manifest set. Then it wrote this table,
before it pasted the set into the import form. The second column is what the configuration of the
demo says.

| Question                | What the operator expects                                                                                                | What the code predicts                                                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nodes                   | One for each of the 30 workloads, and a client                                                                           | 29 and a client. The collector runs as a DaemonSet, and the parser reads only Deployments, StatefulSets, Services and Ingresses                       |
| `astronomy-db`          | A SQL Store: the image is PostgreSQL                                                                                     | A SQL Store                                                                                                                                           |
| `kafka`                 | An Event Stream                                                                                                          | An Event Stream                                                                                                                                       |
| `valkey-cart`           | A cache or a key-value store: Valkey is a Redis fork                                                                     | An App Server. No image hint names Valkey                                                                                                             |
| `opensearch`            | A Search Index                                                                                                           | A Search Index                                                                                                                                        |
| The other 25            | Services                                                                                                                 | App Servers                                                                                                                                           |
| Replicas                | 1 each, as the chart says                                                                                                | 1 each                                                                                                                                                |
| An autoscaler range     | None. The chart has no `HorizontalPodAutoscaler`                                                                         | None. The parser does not read one                                                                                                                    |
| Edges                   | The calls in the compose files: the frontend to 7 services, checkout to 7, and flagd from each service that reads a flag | One edge for each env value that contains the name of a Service. A short name, for example `ad`, can match a longer value, so some edges can be false |
| Kafka and its consumers | Checkout publishes to Kafka, and Kafka delivers to accounting and to fraud detection                                     | Accounting and fraud detection each name Kafka, so each gets an edge to Kafka. Those two edges point from the consumer to the broker                  |
| What the import skipped | The DaemonSet, and the 34 objects that are neither workloads nor Services, each with a reason                            | Nothing. The parser drops any other kind with no record (`parseManifests`), and each workload that it reads maps to a component                       |

### O1.1 on the board: the importer did what its code says

The audit pasted the set into the import form, then pressed "Save and open". The design opened in
a scratch repository in this browser, with no remote. `testbeds/product-audit/import-manifest-file.ts`
imports the same file with no board. It also solves the design on the workload that the form
attaches.

| Figure          | The code predicted                                                             | On the board                                                                 | The same file, with no board       |
| --------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- | ---------------------------------- |
| Nodes           | 29 and a client                                                                | The preview reads "29 nodes, 53 edges". It does not count the client         | 30, with the client                |
| Kinds           | A SQL Store, an Event Stream, a Search Index, and App Servers for the other 26 | The same. `valkey-cart` reads "Compute" (A53)                                | The same                           |
| Replicas        | 1 each                                                                         | 1 each                                                                       | 1 each                             |
| Skipped         | Nothing                                                                        | Nothing (A51)                                                                | 0 skipped                          |
| False edges     | Some, from short Service names                                                 | `grafana → ad` and `opensearch → ad` (A52)                                   | The same two                       |
| Kafka consumers | Two edges from the consumer to the broker                                      | The same (A52)                                                               | The same                           |
| Edge mode       | Not predicted                                                                  | Each edge is synchronous (A52)                                               | 53 of 53                           |
| The client      | Not predicted                                                                  | Connects to accounting, fraud-detection, load-generator and opensearch (A50) | 2,000 rps on each of the four      |
| At 1×           | Not predicted                                                                  | 2.0k rps, a p99 of 1.0 s and 100% errors (A50)                               | A p99 of 1,033.3 ms, 100.0% errors |

**The board shows what the code predicted, and the operator expects something else in four
places.** In each, the board shows the guess of the importer and marks none of them (A50 to A53).
The operator also cannot correct the worst one on the board, because no gesture changes the
component of a node (A54).

### O1.2: the prediction, written before the traces reached the board

The demo does not run yet, so the audit wrote this from the code of the trace importer, in
`otel-import/`. The traces come later, from the file exporter.

| Question                  | What the operator expects                                                | What the code predicts                                                                                                      |
| ------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Nodes                     | One for each service, one for each store and one for Kafka               | One App Server for each `service.name` in the export. A service with no span in the export has no node                      |
| Valkey                    | A cache                                                                  | A Cache, if the spans of the cart say `db.system: redis`. The node takes its name from `server.address`                     |
| PostgreSQL                | One SQL Store                                                            | A SQL Store for each pair of system and `server.address`. Two clients that name the host differently make two nodes         |
| Kafka                     | One Event Stream                                                         | An Event Stream for each topic, from `messaging.destination.name`                                                           |
| Kafka and its consumers   | Checkout publishes, and Kafka delivers to accounting and fraud detection | Each span that names Kafka gives an edge from its service to the topic. So the consumers point at the broker again          |
| Edge mode                 | A publish to Kafka is asynchronous                                       | Each edge is synchronous (`measuredEdge`)                                                                                   |
| Fan-out                   | Measured                                                                 | Measured and marked as measured: one ratio for each pair, across the whole export                                           |
| Service time of a service | Measured, the p50 and the p99                                            | Measured and marked. The p50 comes from the own work of each span. The p99 comes only from a service with 100 spans or more |
| Service time of a store   | Measured                                                                 | The registry default. The importer discards the time that a client span measured (`timing.ts`)                              |
| Rate                      | The rate that the spans show, for each node                              | None. The form attaches the default workload of 2,000 rps of reads                                                          |
| The client                | At the entry of the traffic                                              | At the service with the most spans that have no parent in the export. The load generator starts each trace                  |
| Replicas                  | A trace does not say                                                     | 1 each                                                                                                                      |
| What the import skipped   | Each span and each service that it did not place                         | Only each unknown value of `db.system` or `messaging.system`                                                                |

### O1.2 on the board: the importer did what its code says, and two services carry no service time

The traffic ran for about 13 minutes. Then the audit froze the export at 12:40:17, when each of the
four quietest services passed 100 spans of own work. The snapshot, `otel-demo-traces-window.jsonl`,
has 4,824 lines and 58.5 MB. The audit pasted it into the import form, and
`testbeds/product-audit/import-trace-file.ts` read the same file.

| Figure          | The code predicted                               | On the board                                                                            | The same file, with no board                   |
| --------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Nodes           | One App Server for each service                  | The preview reads "22 nodes, 33 edges", with no client counted                          | 23 nodes with the client, 0 skipped            |
| Valkey          | A Cache, if the spans say `db.system: redis`     | `valkey-cart`, a Cache                                                                  | The same                                       |
| PostgreSQL      | One node for each host name                      | One SQL Store, `astronomy-db`. Both clients name that host                              | The same                                       |
| Kafka           | One Event Stream for each topic                  | One, `orders`                                                                           | The same                                       |
| Kafka consumers | An edge from each consumer to the topic          | `accounting → orders` and `fraud-detection → orders` (A57)                              | The same                                       |
| Edge mode       | Each edge synchronous                            | Each edge synchronous (A57)                                                             | 33 of 33                                       |
| Service times   | Measured, with a p99 only from 100 spans or more | 18 services have measured times. The preview lists each one beside the registry default | The same. flagd and accounting are wrong (A56) |
| The client      | At the service with the most root spans          | At frontend-proxy                                                                       | The same                                       |
| At 1×           | Not predicted                                    | 2.0k rps, a p99 of 3.3 s and 0.1% errors. frontend-proxy and frontend queue             | A p99 of 3,255.2 ms and 0.1% errors            |

**The board and the script agree on each figure, and the code predicted each one but two.** The
importer chose frontend-proxy as the entry, where the prediction guessed the load generator. And the
prediction did not see A56: two services emit spans that are not work, and the importer takes them
as service time. The dashboard of the demo gives the frontend a p99 of 81 ms over five minutes of the
same run (`testbeds/product-audit/demo-figures.ts`).

**The paste costs memory.** The Chrome renderer of the tab rose from 861 MB to 2,393 MB, at more
than 100% CPU for about 5 seconds. Then the renderer held 2 GB for a minute. A first paste into a tab that held
the manifest design left the tab out of reach of the audit, and a new renderer appeared. A second
paste into a new tab worked. So the audit records the cost and no crash, and step 7 measures the
limit.

### O2: the board and the dashboard at today's traffic

The audit set the headline rps of the trace design to 8.34, the rate of frontend-proxy on the
dashboard over 10 minutes. `demo-figures.ts` read the dashboard at 12:51:44, from the server spans
in Prometheus. The board and `import-trace-file.ts` agree on the design: a p99 of 3.2 s, and 0.1%
errors. `screens/demo-trace-today-header.png` and `screens/demo-trace-frontend-today.jpg`.

| Service         | Dashboard rate | Dashboard p99 | Board p99  | Waits on flagd | Board against dashboard |
| --------------- | -------------- | ------------- | ---------- | -------------- | ----------------------- |
| frontend        | 8.75 /s        | 95.9 ms       | 3,240.9 ms | yes            | ×34                     |
| checkout        | 0.065 /s       | 1,260.0 ms    | 3,228.2 ms | yes            | ×2.6                    |
| payment         | 0.063 /s       | 166.0 ms      | 2,337.5 ms | yes            | ×14                     |
| ad              | 0.246 /s       | 42.4 ms       | 2,355.4 ms | yes            | ×56                     |
| recommendation  | 0.431 /s       | 49.5 ms       | 2,334.6 ms | yes            | ×47                     |
| cart            | 1.050 /s       | 14.4 ms       | 2,334.5 ms | yes            | ×162                    |
| product-catalog | 3.122 /s       | 48.9 ms       | 66.2 ms    | no             | +35%                    |
| email           | 0.065 /s       | 43.0 ms       | 18.1 ms    | no             | −58%                    |
| shipping        | 0.193 /s       | 48.4 ms       | 8.3 ms     | no             | −83%                    |
| quote           | 0.131 /s       | 4.6 ms        | 2.3 ms     | no             | −50%                    |
| currency        | 0.537 /s       | 2.0 ms        | 0.5 ms     | no             | −75%                    |

**No service that waits on flagd comes within a factor of 2 of the dashboard (A56).** Each one
inherits the stream time of flagd, because the board adds a synchronous wait on flagd to its own
work. The frontend does 12.7 ms of own work at p99, and it reads 3.2 s.

**The other services miss the dashboard too, in both directions.** Only product-catalog is near,
at +35%. The bucket bounds of the dashboard jump from 10 ms to 50 ms, so a dashboard p99 between the
two is an interpolation. Even so, O2.2 fails on its own terms: no service comes within 10%.

**One correction brings the design near the dashboard, and still not within 10%.** The audit typed
6 ms over the measured p99 of flagd, the time of its longest evaluation. The p99 of the design fell
from 3.2 s to 237 ms (`screens/demo-trace-corrected-header.png`). The table gives four nodes after
the correction.

| Node           | Dashboard p99 | Board p99, after the correction | Board against dashboard |
| -------------- | ------------- | ------------------------------- | ----------------------- |
| frontend       | 95.9 ms       | 237 ms                          | ×2.5                    |
| checkout       | 1,260.0 ms    | 224 ms                          | −82%                    |
| recommendation | 49.5 ms       | 68.5 ms                         | +38%                    |
| cart           | 14.4 ms       | 8.2 ms                          | −43%                    |

| Story | Result  | Why                                                                                                                                                           |
| ----- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O2.1  | partial | The import marks each service time that it measured. The rate goes into the headline rps. No field takes an error rate (A1), and no figure shows its age      |
| O2.2  | fails   | The board has no place for a figure of the dashboard (A59). By hand, no service comes within 10%, and the callers of flagd miss by a factor of 2 to 162 (A56) |
| O2.3  | partial | The WHY panel marks the terms that rest on a default. Nothing names the node that adds the most to a difference                                               |

### O3 and O4 on the corrected design

On the trace design at 8.34 rps, with the p99 of flagd set to 6 ms, the audit set 500 ms on the
recommendation service (O4.1). `screens/demo-trace-recommendation-500.png` and
`screens/demo-trace-frontend-with-slow-recommendation.png`.

| At 8.34 rps         | Before  | With recommendation at 500 ms |
| ------------------- | ------- | ----------------------------- |
| recommendation, p99 | 68.5 ms | 566 ms                        |
| frontend, p99       | 237 ms  | 579 ms                        |
| Header, p99         | 237 ms  | 580 ms                        |

**The slow dependency reaches the frontend, as the measured traffic says it must.** The frontend
calls recommendation for 7% of its requests, which is more than the 1% that a p99 leaves out. So its
p99 takes the 500 ms of recommendation and the calls behind it.

| Story | Result  | Why                                                                                                                                                                       |
| ----- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O3.2  | partial | The WHY panel of a node lists where its load came from, row by row, with the identifier of each request type (A29). "What breaks first?" names no request type            |
| O4.1  | partial | The latency moves the p99 of each caller in the same step. The import gives one request type and no timeouts or retries, so this design cannot show the rest of the story |
| O4.2  | fails   | No setting gives a node or an edge an error rate (A1). A fallback and a breaker are in the file only (A13)                                                                |
| O4.3  | partial | The − control removes one replica, and the board solves again (D4.6). No setting puts a node in a zone (D3.7)                                                             |

### O8: a real incident, a slow shipping service

At 15:34:24 the audit set `intlShippingSlowdown` to 5 seconds, in the flag file that flagd reads.
The shipping service then waits 5 seconds before it answers an order that goes outside the United
States. One of the 9 people of the load generator lives in Canada, so the delay hits about 11% of
checkouts. At 15:43:14 the audit set the flag back to off.

| Dashboard, p99 | Before: 5 minutes to 15:33:51 | During: 5 minutes to 15:42:32 |
| -------------- | ----------------------------- | ----------------------------- |
| shipping       | 5.8 ms                        | 7,850 ms                      |
| checkout       | 192 ms                        | 9,250 ms                      |
| frontend       | 92.3 ms                       | 95.7 ms                       |

No service reported an error. The buckets of the dashboard run from 5,000 ms to 10,000 ms, so both
p99 figures of the incident are interpolations. The true delay is 5 seconds and the normal work.

**On the board, the audit gave shipping the cause of the incident.** The field clamped 5,000 ms to
2,000 ms (A62). With that, checkout read a p99 of 3.5 s, and 224 ms again when shipping returned
to 6 ms (`screens/demo-trace-checkout-incident.png`, `screens/demo-trace-checkout-after-fix.png`).
The board slows the right node for the right reason, and it cannot state the full delay.

| Story | Result  | Why                                                                                                                                                           |
| ----- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O8.1  | partial | The board slows checkout through shipping, as production did. The board cannot take the cause at its real size (A62), and nothing saturated in either system  |
| O8.2  | fails   | The board clamps the cause and does not say so (A62). It has one request type, so it cannot say that the delay hits only the orders outside the United States |
| O8.3  | holds   | With the cause removed, checkout reads 224 ms again, its value before the incident                                                                            |

### Stories that the code settles before the demo runs

Ten stories need no running demo. The code of the app answers each one.

| Story | Result  | Why                                                                                                                                                                                                                                                                     |
| ----- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O1.3  | fails   | No importer reads Terraform or any other infrastructure code. Phase 8 left Terraform for later                                                                                                                                                                          |
| O1.5  | fails   | The import form takes one source at a time, and each import makes a new design. Nothing puts a manifest import and a trace import into one design                                                                                                                       |
| O3.1  | fails   | One slider scales each request type that has a share. No request type has a factor of its own. A share or a fixed rate changes the mix, not the multiplier                                                                                                              |
| O4.4  | partial | The edge inspector says what the model leaves out on that edge, for example the tripping of a breaker, or the depth and lag of a queue. A node says nothing, and a queue shows a backlog beside no wait (A3)                                                            |
| O5.1  | partial | Some rules propose a fix with its effect, for example a timeout or a second replica of a store. The rule on the first nodes to saturate, `scale.fixed-fleet-saturated`, has no fix on purpose. Its comment says that a fix would write a ceiling that the tool invented |
| O5.2  | fails   | No surface lists the nodes with the most capacity that the traffic does not use                                                                                                                                                                                         |
| O6.2  | fails   | Nothing on the board finds a node by its name. The palette searches the components, not the nodes                                                                                                                                                                       |
| O6.4  | fails   | Nothing dims the rest of the board around a group, a team or the path of one request type. A group draws a panel, and the rest of the board stays at full strength                                                                                                      |
| O7.1  | fails   | Each import makes a new scratch design (`createScratchDesignFrom`). No import updates a design, so no import can list what changed                                                                                                                                      |
| O7.2  | fails   | For the same reason, a new import keeps no figure and no correction of the old design                                                                                                                                                                                   |

### The operator's 26 stories: one result for each

Each story in `JOURNEYS.md` §4 gets one result, except O6.1, which step 7 measures on the stress
designs. Step 7 measured it on 2026-09-13, and O6.1 fails (A82). A result cites the section or the
observations that decide it.

| Result   | Count | Stories                                                                      |
| -------- | ----- | ---------------------------------------------------------------------------- |
| holds    | 1     | O8.3                                                                         |
| partial  | 12    | O1.1, O1.2, O1.6, O2.1, O2.3, O3.2, O4.1, O4.3, O4.4, O5.1, O6.3, O8.1       |
| fails    | 13    | O1.3, O1.4, O1.5, O2.2, O3.1, O4.2, O5.2, O6.1, O6.2, O6.4, O7.1, O7.2, O8.2 |
| declined | 0     | —                                                                            |
| open     | 0     | —                                                                            |

| Story | Result  | What decides the result                                                                                                                                                                                          |
| ----- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O1.1  | partial | One rendered file becomes a design, with each workload a node and its replicas. The entry, the workload, a store and three edges are wrong, and 35 objects drop with no record (A50 to A53)                      |
| O1.2  | partial | Each call becomes an edge with a measured fan-out, and each service gets a measured p50 and p99. The import gives no rate and makes each edge synchronous. Two services carry spans that are not work (A56, A57) |
| O1.3  | fails   | No importer reads infrastructure code                                                                                                                                                                            |
| O1.4  | fails   | The manifest import lists nothing that it drops (A51). The trace import lists only unknown systems, and a service with no span has no node                                                                       |
| O1.5  | fails   | Nothing puts two imports into one design                                                                                                                                                                         |
| O1.6  | partial | The name of a node changes, and an edge can reverse, as on a drawn design. The component cannot change (A54), an emptied field changes nothing (A60), and a typed figure stays "measured" (A61)                  |
| O2.1  | partial | O2                                                                                                                                                                                                               |
| O2.2  | fails   | O2 (A56, A59)                                                                                                                                                                                                    |
| O2.3  | partial | O2                                                                                                                                                                                                               |
| O3.1  | fails   | One multiplier for each request type that has a share                                                                                                                                                            |
| O3.2  | partial | O3 and O4                                                                                                                                                                                                        |
| O4.1  | partial | O3 and O4                                                                                                                                                                                                        |
| O4.2  | fails   | No error rate on a node or an edge (A1)                                                                                                                                                                          |
| O4.3  | partial | The − control removes one replica, and no setting names a zone                                                                                                                                                   |
| O4.4  | partial | An edge says what the model leaves out, and a node does not                                                                                                                                                      |
| O5.1  | partial | Some rules propose a fix, and the rule on the first nodes to saturate has none                                                                                                                                   |
| O5.2  | fails   | No surface lists the capacity that the traffic does not use                                                                                                                                                      |
| O6.1  | fails   | At 250 nodes, a design opens in 3.3 s, and a frame of its traffic animation takes 400 ms. At 25 nodes, the figures are 0.18 s and 16.7 ms (A82)                                                                  |
| O6.2  | fails   | No search finds a node                                                                                                                                                                                           |
| O6.3  | partial | At the zoom of the frame, the border of a card still shows which nodes saturate. The frame crops at 30 nodes (A55)                                                                                               |
| O6.4  | fails   | Nothing dims the rest of the board                                                                                                                                                                               |
| O7.1  | fails   | Each import makes a new design                                                                                                                                                                                   |
| O7.2  | fails   | Each import makes a new design, so nothing keeps the old figures or corrections                                                                                                                                  |
| O8.1  | partial | O8                                                                                                                                                                                                               |
| O8.2  | fails   | O8 (A62)                                                                                                                                                                                                         |
| O8.3  | holds   | O8                                                                                                                                                                                                               |

## Observations from step 4

| Identifier | Kind       | Severity | Story      | Observation                                                                                              |
| ---------- | ---------- | -------- | ---------- | -------------------------------------------------------------------------------------------------------- |
| A50        | misleads   | 1        | O1.1, O2.2 | An imported design fails every request at 1×, on a workload that nobody gave                             |
| A51        | misleads   | 1        | O1.4       | The manifest import drops the collector and 34 other objects, and says nothing                           |
| A52        | misleads   | 1        | O1.1       | The manifest import makes false edges, points consumers at their broker, and makes each edge synchronous |
| A53        | misleads   | 1        | O1.1       | The manifest import makes Valkey an App Server                                                           |
| A54        | cannot say | 2        | O1.6       | The board cannot change the component of a node                                                          |
| A55        | scale      | 2        | O6.3       | Framing crops the imported demo at 30 nodes                                                              |
| A56        | misleads   | 1        | O1.2, O2.2 | The trace import takes stream spans and a lag span as service time                                       |
| A57        | misleads   | 1        | O1.2       | The trace import makes each edge synchronous, and points consumers at their topic                        |
| A58        | defect     | 3        | O2.1       | A measured figure shows float noise, for example 0.027957999999999997 ms                                 |
| A59        | cannot say | 2        | O2.2       | The board has no place for a figure of the dashboard, so it cannot show a difference                     |
| A60        | defect     | 2        | O1.6, O2.1 | An emptied number field keeps its old figure in the design, and nothing returns a figure to its default  |
| A61        | misleads   | 1        | O2.1       | A figure that the user types over keeps the mark of a measured figure                                    |
| A62        | cannot say | 2        | O4.1, O8.1 | A service time field accepts 1 to 2,000 ms, and the import and the solver go past both ends              |

**A50. An imported design fails every request at 1×, on a workload that nobody gave.**

- Reproduction: paste the joined manifest set into the import form, and press "Save and open".
  `screens/demo-import-board.jpg`. `import-manifest-file.ts` gives the same numbers with no board.
- Expected: at today's traffic, the demo serves its requests. Its load generator sends
  approximately one task a second.
- Saw: the header reads 2.0k rps, a p99 of 1.0 s and 100% errors. The form attaches the default
  workload, 2,000 rps of reads at the client (`createDefaultWorkload`). The client connects to each
  workload that no other workload names: accounting, fraud-detection, load-generator and
  opensearch. Each of the four edges carries the full 2,000 rps, so 8,000 rps enter the system. Of
  the 30 nodes, 12 queue and 9 saturate.
- Why it matters: O2 starts from this board. The first figure that the operator reads says that
  their system fails each request, and the system runs.

**A51. The manifest import drops the collector and 34 other objects, and says nothing.**

- Reproduction: the same import. Read the preview before "Save and open".
- Expected: O1.4 lists each object that the import skipped, with the reason. The Phase 8 record
  decided the same for an unmapped kind: skip it, and tell the user what the import skipped.
- Saw: the preview reads "29 nodes, 53 edges." and lists nothing. Of the 92 objects, 35 become
  neither a node nor an edge. The 35 are the DaemonSet of the collector, 21 ConfigMaps, 5
  ServiceAccounts, 3 ClusterRoles, 3 ClusterRoleBindings, a Secret and a PodDisruptionBudget.
- `parseManifests` drops each kind outside Deployments, StatefulSets, Services and Ingresses. Its
  comment calls the result "silently absent". Only a workload that maps to no component reaches
  the skip list.
- The collector is a real service, and each service of the demo sends its telemetry to it. None
  of those calls reaches the board.
- Why it matters: `JOURNEYS.md` §4 names this as a reason to stop, an import that "loses services
  or connections and does not say so".

**A52. The manifest import makes false edges, points consumers at their broker, and makes each
edge synchronous.**

- Reproduction: the same import, and `import-manifest-file.ts`.
- Expected: the calls that the compose files of the demo declare, with each publish to Kafka
  asynchronous.
- Saw: `grafana → ad` and `opensearch → ad` are false. `inferEdges` makes an edge when any env
  value of a workload contains the name of a Service. An env value of each of the two contains the
  letters `ad`. Accounting and fraud detection each name Kafka, so each gets an edge to Kafka,
  against the direction of the messages. All 53 edges are synchronous, so checkout waits for its
  publish to Kafka.
- Why it matters: Kafka on the board has no consumer, so nothing reads what checkout publishes.
  The publish also adds the time of the broker to the checkout path.

**A53. The manifest import makes Valkey an App Server.**

- Reproduction: the same import. Select `valkey-cart`. `screens/demo-import-valkey-inspector.jpg`.
- Expected: a Cache or a Key-value store. Valkey is the Redis fork that holds the carts of the
  demo.
- Saw: the inspector reads "Compute", with the settings of an App Server. The image hints in
  `component-mapping.ts` name `redis` and `memcached`, and not `valkey`. Nothing on the node says
  that the importer guessed.
- Why it matters: the registry gives a Key-value store and an App Server a different capacity and
  latency. So the cart path gets the numbers of the wrong component.

**A54. The board cannot change the component of a node.**

- Reproduction: select `valkey-cart`, and open its context menu.
  `screens/demo-import-context-menu.jpg`.
- Expected: O1.6 changes the kind of a node with the gestures of a drawn design.
- Saw: the inspector has no control for the component. The context menu offers Duplicate, Bring
  to Front, Send to Back, Group, Delete and Add node. `Command` has no op that changes a component.
  The workaround deletes the node with its name, its edges and its figures. Then the user adds a
  new component and connects each edge again.

**A55. Framing crops the imported demo at 30 nodes.**

- Reproduction: the imported design. Press "Frame the whole design" or Shift+1, then pan up and
  down. `screens/demo-import-shift1-cropped.jpg`, `screens/demo-import-above-frame.jpg` and
  `screens/demo-import-below-frame.jpg`.
- Expected: O6.3 reads the whole platform at one zoom. The frame shows each node.
- Saw: after the frame, accounting, fraud-detection, astronomy-db and kafka are above the view,
  and opensearch is below it. `fitCamera` clamps the zoom to the floor of 0.3 (`camera.ts`). The
  comment on the floor says that it frames "anything the corpus builds". The largest starter in
  the corpus has 9 nodes, and the demo has 30.
- At the zoom of the frame, each card shows only its name. The border of a card still shows which
  nodes saturate.
- Why it matters: U5 promises 250 nodes. At 30 nodes, the one control that shows the whole design
  crops it, and nothing says so.

**A56. The trace import takes stream spans and a lag span as service time.**

- Reproduction: import `otel-demo-traces-window.jsonl`, then select flagd.
  `screens/demo-trace-flagd-inspector.jpg`. `import-trace-file.ts` prints the same figures.
- Expected: the service time of flagd is the time of a flag evaluation. The spans of the demo put
  that under 6 ms, for 1,807 `ResolveBoolean` calls.
- Saw: flagd carries a measured p99 of 2,161.7 ms from 9,081 spans. Of its spans, 75 are
  `flagd.evaluation.v1.Service/EventStream`, with a p50 of 2.2 s, and 4 are v2 streams of 600 s
  each. A server span that holds a stream open is not work, and the importer counts each one
  (`isOwnWork` in `timing.ts`).
- Saw: accounting carries a measured p99 of 53,739 ms and a p50 of 510 ms, from 104 spans. Its root
  span `order-consumed` lasts 13.2 s at p50 and 64.8 s at most. The consumer span that receives an
  order takes 62 ms at p50, and the work on the database takes under 2 ms at p50.
- Why it matters: the board reads a p99 of 3.3 s for the design, and flagd reads 2.3 s at 3% of its
  capacity. The first figure of O2 differs from the dashboard by a factor of 40.
- The error spreads. Each service that waits on flagd inherits its stream time. At today's traffic,
  cart reads 2,334.5 ms on the board, where the dashboard reads 14.4 ms (O2).

**A57. The trace import makes each edge synchronous, and points consumers at their topic.**

- Reproduction: the same import, and `import-trace-file.ts`.
- Expected: O1.2 tells a synchronous request from a message through a broker. The spans say which
  is which, because each consumer of the demo emits a consumer span.
- Saw: all 33 edges are synchronous, because `measuredEdge` writes `mode: "sync"` for each. A
  dependency edge runs from the service of the span to the topic. So `accounting → orders` and
  `fraud-detection → orders` point from the consumer to the broker, and checkout waits for its
  publish.
- A52 is the same result from the manifest import, through a different code path.

**A58. A measured figure shows float noise, for example 0.027957999999999997 ms.**

- Reproduction: the same import. Select flagd. `screens/demo-trace-flagd-inspector.jpg`.
- Saw: the p50 field of flagd reads `0,027957999999999997`, and the p99 field reads
  `2161,680834`. The importer divides a duration in nanoseconds to milliseconds (`trace.ts`), then
  subtracts the time of the children (`timing.ts`), and nothing rounds the result. The inspector
  shows the value that the importer wrote.
- Why it matters: 18 significant digits claim a precision that no trace has.

**A59. The board has no place for a figure of the dashboard, so it cannot show a difference.**

- Reproduction: the trace design at 8.34 rps. The traffic panel and the inspector of a node.
  `screens/demo-trace-today-header.png`.
- Expected: O2.2 puts the figure of the board next to the figure of the operator, with the
  difference in percent.
- Saw: the traffic panel takes the headline rps, the entry and the request types. A node takes a
  service time. No surface takes a measured p99 of a node or of a request type, or shows a
  difference. The audit made the O2 table by hand, from `demo-figures.ts` and
  `import-trace-file.ts`.

**A60. An emptied number field keeps its old figure in the design, and nothing returns a figure to
its default.**

- Reproduction: the trace design. Select flagd, empty "Service time (p99)", and press Tab.
  `screens/demo-trace-flagd-p99-emptied.jpg`. Reload the page.
  `screens/demo-trace-flagd-p99-after-reload.jpg`.
- Expected: an empty field returns the figure to its default. The help text of the field says that
  the tail, left alone, tracks the median.
- Saw: the field shows nothing, and the reading of flagd stays at a p99 of 2.3 s, with 171 ms in
  queue. After a reload, the field reads `2161,680834` again. `NumberField` returns early on an
  empty input (`param-field.tsx`), so the design never changes. `unsetParam` exists as a command,
  and no control in `src/` calls it.
- The workaround is to type a number, which keeps the mark of a measured figure (A61).

**A61. A figure that the user types over keeps the mark of a measured figure.**

- Reproduction: the trace design. Select flagd, and type 6 in "Service time (p99)".
  `screens/demo-trace-flagd-typed-measured.png`.
- Expected: U2 and O2.1 say that each figure states what it rests on. A figure that the user typed
  rests on the user, not on a trace.
- Saw: the field reads 6, and its mark still says "measured". `setParam` replaces the value and
  keeps the `provenance` of the node as it was (`commands.ts`). `unsetParam` keeps it too. Only the
  two importers set a provenance.
- Why it matters: after a correction, the board says that a typed figure came from a trace. O2 then
  compares the dashboard with figures that the board calls measured and that nobody measured.

**A62. A service time field accepts 1 to 2,000 ms, and the import and the solver go past both
ends.**

- Reproduction: the trace design. Select shipping, and type 5000 in "Service time (p99)".
  `screens/demo-trace-shipping-p99-clamped.png`.
- Expected: O8.1 gives the board the cause of an incident, here a delay of 5 seconds on shipping.
- Saw: after Tab, the field reads 2000, and nothing says why. The App Server declares `min: 1` and
  `max: 2000` for both service times (`app-server.yaml`), and `NumberField` clamps a typed value to
  that range.
- The import does not use the range. It wrote a p50 of 0.028 ms and a p99 of 2,161.7 ms on flagd.
  The solver accepts any service time from 0 upwards (`SOLVER_FIELD_DOMAIN`). So an imported figure
  can run in the solve, and the user cannot type the same figure back.
- Why it matters: the incident of O8 takes 5 seconds, and the board can state at most 2 seconds for
  it.

## Step 5: the reviewer, on the checkout design

The reviewer works on `checkout-sync` in the audit repository. On 2026-09-12 the product owner
approved two pushes to that repository. The first is a branch and one pull request for R3, and the
second is one commit to `main` for R4. The GitHub connection of the app expired during the step,
and the product owner connected it again. The code and the CLI settle most stories, and the board
settles R3.2, R4.1 and R4.2.

### What the code and the CLI settle

**The CI gate, run as a pull request runs it.** The audit changed a copy of `checkout-sync`: the
call from payments to the provider keeps its 2 attempts and loses its timeout. `kzkt check`, run
from the copy, fails with one finding and exit code 1.

```
error  kzkt/checkout.design.yaml:65  This edge retries, and has no timeout — … (retry.without-timeout)
```

`kzkt diff`, run the way `.github/workflows/design.yml` runs it, gives the comment that a reviewer
reads. Pull request #1 of `Dovalization/kzkt` carries the same kind of comment, for a design
that did not change.

```
### What this changes

- kzkt/checkout.design.yaml — p99 +3.7ms, errors +0.00%
```

### What the board settles

**R3, a change sent as a pull request.** On `checkout-sync`, the audit made the branch
`payments-on-4-replicas` in the git panel. The branch dialog gave "update-design" as the name. The
audit set Payments to 4 replicas. The commit form gave the message "Scaled to 4", and "Commit on
payments-on-4-replicas" committed and pushed. A toast then asked "Open a pull request into main?",
with the button "Open".

The button opens the form of GitHub, at the address that `propose.ts` makes. The form had the
title "Scaled to 4" and no description (A68). Pull request #1 of the audit repository got no check and no
comment, because the repository has no workflow.

**R4, two changes to one figure.** The audit set Payments from 2 replicas to 4 on `main`, and did
not commit. From a clone, it pushed `333c182` to `main`, which sets Payments to 3, as a teammate
does. "Check main against the repository" then opened the dialog "main moved under your work"
(`screens/review-conflict-dialog.jpg`).

The dialog names each change, "You Payments ×2 → ×4" and "The repository Payments ×2 → ×3".
Below them, it gives the change in p99 and in errors from the board to theirs, +0 ms and +0.0%.
The dialog gives no figure for one version alone, and no control opens theirs on the board.

While the copy holds uncommitted work, the dialog disables "Take theirs" and "Replay mine onto
theirs", and it does not close (A65). The toast of the check names commits that do not exist
(A66). The only enabled answer pushes a new branch, and the product owner did not approve that
push. So the audit opened another design of the repository, at the address of the branch
`fan-out-on-read`.

A copy with uncommitted work stays on its branch, so the check did not run, and the git panel was
available. The audit committed on `main`, and `main` on GitHub stayed at `333c182`. Back
on `checkout-sync`, the dialog opened again, with all three answers enabled. "Take theirs" moved
`main` to `333c182` with no push. After that, no branch holds the commit of the audit (A67).

After the tests, the audit closed pull request #1, deleted its branch, and pushed `d0f11a8` to
`main` to revert `333c182`.

### Results

Each of the 18 stories of the reviewer has a result: 1 holds, 10 are partial and 7 fail.

| Story | Result  | Why                                                                                                                                                                                                                                                                                                 |
| ----- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1.1  | partial | The GitHub App is installed on the repositories that the user chooses. The design goes through the proxy of the KZKT server on its way to GitHub, which ADR-030 decided (A64)                                                                                                                       |
| R1.2  | partial | The repository page lists each design by its title and its name. The page shows the full path only for a file that it cannot read, and nothing searches the list                                                                                                                                    |
| R1.3  | partial | The address names the repository, the branch and the design, and the bottom bar shows the branch and the commit. No address names a commit (A48)                                                                                                                                                    |
| R2.1  | partial | The CI job posts one line for each design: the change in p99 and in errors. It gives no values before and after, no request types, no nodes, no owners and no targets (A45). A change that rounds to zero prints as "+0.00%"                                                                        |
| R2.2  | fails   | Nothing on the board compares a branch with its base, or marks what a branch changed                                                                                                                                                                                                                |
| R2.3  | fails   | Nothing puts one service of the design before and after a change                                                                                                                                                                                                                                    |
| R2.4  | fails   | The board has no copy of a figure, and a link opens the head of a branch (A47, A48)                                                                                                                                                                                                                 |
| R3.1  | holds   | The working copy lives in this browser, and it keeps edits after the tab closes. The bar marks work that is not committed with `*`, and a commit that only this browser has as "Only on this device"                                                                                                |
| R3.2  | partial | One action commits and pushes. A toast then offers a pull request, in the word of the provider, and opens the form of GitHub. The form has the commit message as its title, and no description (A68). Phase 40 decided not to open a pull request through the API                                   |
| R4.1  | partial | The dialog names the change of each side, and gives the change in p99 and in errors from the board to theirs. The dialog gives no figure for one version alone, and no control opens theirs on the board                                                                                            |
| R4.2  | fails   | Each answer is a whole version: take theirs, replay mine onto theirs, or keep mine. No answer takes one side for each part. Replay commits at once, with no solve to see first (`conflict-resolution.ts`). While the copy holds uncommitted work, the only enabled answer pushes a new branch (A65) |
| R4.3  | fails   | A change on the remote opens the conflict dialog whenever this copy has work of its own, even a change to layout alone. The dialog then says that the two sides are independent, and still asks (`repository-binding.ts`, `conflict-dialog.tsx`). The audit did not push a change to layout alone   |
| R5.1  | fails   | No file holds a target (A45). `kzkt.config.yaml` holds `failOn`, `ignore` and `gateProfiles`                                                                                                                                                                                                        |
| R5.2  | partial | In the KZKT repository, `design.yml` runs `kzkt check` on each pull request, with no account and no network. The audit repository has no workflow, so its pull request got no check. A team cannot get the gate, because the starter template does not exist and `kzkt` is not on npm (A63)         |
| R5.3  | partial | The failure names the rule, the file, the line and the reason. It names no target, no figure and no limit, and it does not say how to see the failure on the board                                                                                                                                  |
| R5.4  | partial | `ignore` stops the gate from failing on a rule, and a rule name with a mistake fails the check. The acceptance covers the whole repository, and it has no reason (A46)                                                                                                                              |
| R6.1  | fails   | `owners` is a field of a node, in the file only. No control shows it, sets it or filters by it                                                                                                                                                                                                      |
| R6.2  | partial | The History panel solves a past commit with today's solver, and shows its figures beside its parent. It does not open that commit on the board, or compare it with today (A48)                                                                                                                      |

## Observations from step 5

| Identifier | Kind     | Severity | Story      | Observation                                                                                                   |
| ---------- | -------- | -------- | ---------- | ------------------------------------------------------------------------------------------------------------- |
| A63        | defect   | 2        | D1.1, R5.2 | The starter template does not exist, and its gate calls a package that is not on npm                          |
| A64        | declined | 3        | R1.1       | The design passes through the proxy of the KZKT server on its way to GitHub                                   |
| A65        | defect   | 2        | R4.2       | While the copy holds uncommitted work, the conflict dialog does not close, and its only enabled answer pushes |
| A66        | defect   | 3        | R4.2       | The check says that this copy has commits of its own, when it holds only uncommitted work                     |
| A67        | defect   | 3        | R4.2       | "Take theirs" deletes a commit that only this browser has, and the dialog does not say so                     |
| A68        | friction | 3        | R3.2       | The pull request from the board has no description, and its title does not name the node                      |

**A63. The starter template does not exist, and its gate calls a package that is not on npm.**

- Reproduction: `/designs`, "Create a designs repository". The button opens `github.com/new` with
  `template_owner=Dovalization` and `template_name=designs-starter` (`starter.ts`). Then look
  up `Dovalization/designs-starter` with the `gh` CLI, and `kzkt` in the npm registry.
- Expected: a user with no repository makes one from the template, with a `kzkt check` workflow in
  it.
- Saw: `gh`, signed in as Dovalization, says "Could not resolve to a Repository". The comment on
  `STARTER_TEMPLATE` says that the template "has to EXIST for any of it to work". The npm registry
  answers 404 for `kzkt`, and the gate of the starter runs `npx kzkt check` (`starter.ts`).
- Why it matters: the page offers this button to each user who has no repository. The repository
  cannot come from the template, and the gate that it promises cannot run.

**A64. The design passes through the proxy of the KZKT server on its way to GitHub.**

- Reproduction: `src/app/api/git/[...path]/route.ts`, and any push or fetch from the board.
- Expected: R1.1 says that the design goes to no server other than the Git provider. The team can
  tell its security review so.
- Saw: a browser cannot speak the git protocol to GitHub, so the app sends each git request
  through a route on its own server. The route reads the GitHub token of the user from the
  encrypted session cookie, buffers the body of a push, and sends both to GitHub. Nothing on the
  server stores the design or the token.
- Declined: ADR-030 chose the proxy, and calls it "a security surface" with its guards in scope.
  The story asks for more than that decision gives, so this is a record, not a gap.

**A65. While the copy holds uncommitted work, the conflict dialog does not close, and its only
enabled answer pushes.**

- Reproduction: `checkout-sync` on `main` in the audit repository. Set Payments to 4 replicas, and do not
  commit. From a clone, push a commit to `main` that sets Payments to 3. Then press "Check main
  against the repository" in the git panel. `screens/review-conflict-dialog.jpg`.
- Expected: R4.2 says that the reviewer chooses a version. The dialog says "Commit your changes to
  take theirs", so the reviewer needs to reach the commit form.
- Saw: the dialog disables "Take theirs" and "Replay mine onto theirs". The × and Escape do
  nothing, because the dialog has `open` and no `onOpenChange` (`conflict-dialog.tsx`). The dialog
  covers the git panel, so the reviewer cannot reach the commit form. A reload opens the dialog
  again, because the check runs when the design opens and counts uncommitted files.
  The only enabled answer, "Keep mine", pushes a new branch `main-local` (`conflict-resolution.ts`).
- Why it matters: the reviewer cannot take the teammate's version, or replay onto it. The only exit
  on the screen pushes a branch that the reviewer did not want. The audit left through the address
  of another branch, and the app tells nobody about that route.

**A66. The check says that this copy has commits of its own, when it holds only uncommitted work.**

- Reproduction: the steps of A65. The toast is at the top of `screens/review-conflict-dialog.jpg`.
- Expected: the toast names the uncommitted work, because that work stops the update.
- Saw: "This copy has commits of its own. Push them first." The copy had no commit of its own, only
  an uncommitted change. `SYNC_SAID.refused` in `git-controls.tsx` gives the same words
  for each refusal of the check.
- Why it matters: the toast sends the reviewer to commits that do not exist. A commit and a push do
  not help either, because the remote is ahead.

**A67. "Take theirs" deletes a commit that only this browser has, and the dialog does not say so.**

- Reproduction: the steps of A65. Then open another design of the repository at the address of a
  branch that the remote has, and commit on `main` in the git panel. Open `checkout-sync` on `main`
  again, and click "Take theirs".
- Expected: the dialog said "Commit your changes to take theirs — that overwrites these files, the
  way git checkout does". A checkout keeps each commit on its branch.
- Saw: "Take theirs" writes the commit of the remote into `main` with force, and does a checkout
  with force (`resetToRemoteBranch`, `refs.ts`). After that, no branch holds the commit of the
  reviewer. The dialog said nothing about that commit. The audit has no screenshot, because a
  second run needs a push that the product owner did not approve.
- Why it matters: a reviewer who does what the dialog says loses the commit that the dialog told
  them to make, with no warning.

**A68. The pull request from the board has no description, and its title does not name the node.**

- Reproduction: on `checkout-sync`, make a branch in the git panel. Set Payments to 4 replicas,
  commit, and click "Open" in the toast.
- Expected: the goal of R3 is a pull request with a description that a reviewer can use.
- Saw: the branch dialog gave the name "update-design". The commit form gave the message "Scaled to
  4", and the form of GitHub used it as the title, with no description. The pull request gives no
  figure and names no node.
- Why it matters: the reviewer writes the description by hand, and gets the figures from the
  board. A repository with no workflow gets no comment from the gate either.

## Step 6: the pass with no knowledge of the code

On 2026-09-12, a subagent tested D1 to D3 on option W of the feed pair, in the browser. The
subagent got the brief of the decision maker and a goal, and nothing more. The subagent read no code
and no document, and its design stayed in this browser. The goal gave the workload of step 3 and the
shape of option W, but not the sizes. The subagent chose each component and each size.

### What the pass did

| Point                                                         | Time from the start |
| ------------------------------------------------------------- | ------------------- |
| The first figure, on the client that a new design starts with | 69 seconds          |
| The design built and sized                                    | 19 minutes          |
| The workload given                                            | 22 minutes          |
| The limit found                                               | 29 minutes          |

**The build.** The pass found the control that adds a node at the fourth try: a right-click, then
"Add node" (A44). A double-click, `/`, Cmd+K and `-` did nothing. The pull from a port came later,
by chance. No product name found a component, so the pass read the descriptions to choose each
kind (A41). The description of the Key-value store decided between it and the Cache.

The pass sized each part for approximately 65% of its capacity at the peak, on the defaults. The
Timeline API got 5 replicas and no autoscaler, where step 3 gave it an autoscaler with a
ceiling of 16. The fan-out workers got 2 replicas, where step 3 gave them 4.

**The workload.** The pass gave 10,000 rps as the rate, and a split of 98% reads. The split did not
send the reads to the Timeline API and the writes to the Post API (A71). A second request type did,
but it also added 5,000 rps of reads, and it gave the new type a fan-out of 1 (A70).

**The answer of the pass.** The Timeline API gives way first, at 1.5×, because its 5 replicas serve
15,000 rps for 9,800 reads. The fan-out workers reach 100% at 5× by the arithmetic of the pass, and
the list says 6× (A73). At 1×, the posts had 26 ms at the median and 117 ms at the tail. The
reads had 57 ms at the tail, and step 3 got the same three figures. The pass did not trust the
multiples, because each capacity rests on a default.

**What the pass did not find.** The pass found no lag on the stream, which `MODEL.md` §7 lists as a
limit. The pass also found no median for each request type (A28), and no exact multiple for a limit
(A73).

**Reports that the audit did not check.** The pass said that a card follows the pointer only after
a second move, and that a drag did not move the slider back. The badge of the Next.js development
build covers the ISSUES tab, and a production build has no such badge.

### D1 to D3: the pass against step 3

No result of step 3 changes. The pass confirms A26, A28, A29, A36, A41 and A44, and it adds twelve
observations, A69 to A80. The pass did not test D1.6, D2.3, D2.5, D3.6 or D3.7.

| Story | Step 3  | What the pass saw                                                                                                                                                        |
| ----- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1.1  | partial | A figure at 69 seconds, and a design worth a comparison at 22 minutes. The control that adds a node at the fourth try (A44). A red warning in the first dialog (A80)     |
| D1.2  | partial | The client of a new design shows figures at once. The dialog asks for a name and a place                                                                                 |
| D1.3  | fails   | No product name finds a component. The pass chose each kind from its description (A41)                                                                                   |
| D1.4  | partial | The pull from a port, found late. An edge from the stream to its consumer starts synchronous (A69). Two edges from the load balancer each carry all of its traffic (A71) |
| D1.5  | partial | Each figure says "rule of thumb" or "estimate". The description of the Key-value store decided the choice                                                                |
| D2.1  | partial | The header takes the rate and the split in one step. The split alone does not send reads and writes to different nodes (A71)                                             |
| D2.2  | partial | A second request type shows the "Carries" boxes on each edge, adds 50% more reads, and gets default values on each edge (A70, A71)                                       |
| D2.4  | partial | The fan-out is a field of the edge, for each request type                                                                                                                |
| D3.1  | partial | "Holds to 1.5×" names the rung where the Timeline API gives way (A26). The rungs show a limit at 5× as 6× (A73). The ticks of the slider have no labels (A78)            |
| D3.2  | partial | Each state is in words, beside a figure of load (A79). The workers show "Failing" at 20% of their capacity (A72). The stream shows no lag, a known limit (`MODEL.md` §7) |
| D3.3  | partial | The header p99 is the one of the posts, and no request type has its own median (A28)                                                                                     |
| D3.4  | partial | The WHY panel gave the equation of the usage of the timelines. `writeCost` and `segment-1` are identifiers (A29)                                                         |
| D3.5  | partial | The − and + buttons change the replicas, and the list follows. Ten replicas on the Timeline API moved "Holds to" from 1.5× to 3× (A36)                                   |

## Observations from step 6

| Identifier | Kind       | Severity | Story      | Observation                                                                                                                         |
| ---------- | ---------- | -------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| A69        | defect     | 2        | D1.4       | An edge from a stream or a queue to its consumer starts synchronous, so the stream waits on its consumer                            |
| A70        | defect     | 2        | D2.2       | A second request type adds half the traffic again as reads, and the edges keep their values for the first type only                 |
| A71        | friction   | 2        | D2.1, D2.2 | With one request type, no edge can send reads and writes to different nodes, and the control for it appears only with a second type |
| A72        | cannot say | 2        | D3.2       | A fan-out cannot say that its calls are independent, so one failed call fails the whole request                                     |
| A73        | friction   | 2        | D3.1       | The list of limits samples nine rungs, so a limit at 5× reads as 6×                                                                 |
| A74        | defect     | 2        | D1.4       | The frame of the board scrolls sideways or up, and hides part of the toolbar and the inspector                                      |
| A75        | defect     | 3        | D1.4       | "Lay the design out by flow" can do nothing, and then says nothing                                                                  |
| A76        | friction   | 3        | D1.1       | No input that a mouse user tries zooms the board, and nothing on screen says how                                                    |
| A77        | friction   | 3        | D1.4       | A placement opens the inspector, and the inspector covers the right fifth of the board                                              |
| A78        | friction   | 3        | D3.1       | The ticks of the traffic slider have no labels, and a row of the list does not move the slider                                      |
| A79        | vocabulary | 3        | D3.2       | A state word sits beside a figure of load, and nothing says where each state starts                                                 |
| A80        | friction   | 3        | D1.1, D1.2 | The new-design dialog marks the chosen place with a tint only, and warns in red that the browser may clear the design               |

**A69. An edge from a stream or a queue to its consumer starts synchronous, so the stream waits on
its consumer.**

- Reproduction: add an Event Stream and a Worker, and pull an edge from the stream to the worker.
  `screens/fresh-page-shift-sideways.jpg` shows the result in the Issues panel.
- Expected: a stream does not wait on its consumer. The Event Stream declares
  `inboundEdgeMode: async`, so an edge into a stream starts asynchronous.
- Saw: the edge started as "Synchronous — the caller waits", and its inspector said that the
  stream waits on this call. With the workers saturated, `sync.no-timeout-into-saturated` fired on
  that edge. A new edge takes its mode from the target only, `target?.inboundEdgeMode ?? "sync"`
  (`connect-edge.ts`). The Worker declares no mode, so each edge into a worker starts synchronous,
  from a stream too.
- Why it matters: if the user does not change the mode, the stream waits, and a warning names a
  wait that does not exist. The pass changed the mode because it knows Kafka.

**A70. A second request type adds half the traffic again as reads, and the edges keep their values
for the first type only.**

- Reproduction: set a fan-out of 150 on an edge while the workload has one request type. Then add
  a request type in "Customize traffic segments". `screens/fresh-second-request-type.jpg`.
- Expected: a new request type takes a share of the same traffic, and each edge keeps the values
  that the user gave.
- Saw: the new type starts as "New segment", with "Share of rps" 50 and the kind "Read — a cache
  can absorb it" (`workload-panel.tsx`). Nothing scales the shares to a total of 100%, so the
  traffic went from 10,000 rps to 15,000, with 3.8% errors. Each edge keeps its values for each
  request type, so the fan-out of 150 stayed with the first type. The new type got a fan-out of 1
  and a share of 100% (`by-segment.ts`, `walk.ts`). Nothing said so.
- Why it matters: the answer changed with no notice. The pass saw it only because the timelines
  showed 10,000 rps where it expected approximately 40,000, and it typed the fan-out again.
- Repaired, added 2026-12-13: after `235324bc`, a new request type takes a share of 1/(n+1) and
  copies the edge values of the first type. The split of reads and writes lost the edge values in
  the same way, and `f3989b9e` fixed that path. After `d2f57328`, the traffic panel says that the
  slider and the request types are one control, and that a new type starts as Read. After
  `dada0606`, a change of request types is one undo step, with the edges that it re-keyed. An undo
  no longer leaves edges that name types the workload has lost.

**A71. With one request type, no edge can send reads and writes to different nodes, and the
control for it appears only with a second type.**

- Reproduction: a workload with one request type and a split of 98% reads. Connect a load balancer
  to two App Servers, one for reads and one for writes.
- Expected: D2.2 says that one request type can take a path that another does not. The reads go
  to one service, and the writes go to the other.
- Saw: each edge carried all the traffic of the load balancer, because a share starts at 100%. The
  split of reads and writes divides one request type, and an edge cannot route a part of a type.
  The "Carries" boxes, which route a type around an edge, appear only when the workload has two
  types (`edge-panel.tsx`). The pass found them after it added a second type for another reason.
  `screens/fresh-second-request-type.jpg` shows the boxes.
- Why it matters: the control that the persona needs stays hidden until the persona does
  something else first.
- Repaired, added 2026-12-13: Phase 59 closed A71 with no change. After `2f756960`, each edge of a
  workload with one request type shows Reads and Writes under "Carries". The first box that the
  user clears splits the type into reads and writes. After `13198fa8`, an edge shows the per-type
  fields only for the types that can reach it. After `ae46b0e3`, a new edge says that it carries
  every type, where the other edges of its source carry fewer.

**A72. A fan-out cannot say that its calls are independent, so one failed call fails the whole
request.**

- Reproduction: a Worker with a fan-out of 150 to a Key-value store, at 1× of the feed workload.
  `screens/fresh-failing-at-20-percent.png`.
- Expected: a fan-out worker that writes 150 timelines retries or skips one failed write. The post
  does not fail.
- Saw: the workers showed "Failing" at 20% of their capacity: "0.0% from this node, 1.5% inherited
  from what it calls, amplified by fan-out". The Key-value store has an error rate of 0.01% by
  default, and 1 − 0.9999¹⁵⁰ is 1.5% (`edge.ts`). `MODEL.md` §3 records the choice: "a request
  needing N responses fails if any one does". No field of an edge says that the calls are
  independent. The only near control is a fallback, and a fallback removes all the errors of the
  edge.
- Why it matters: a node at 20% of its capacity shows the word for a failure, and at 6× the same
  badge said 100%. The persona did not trust the error figures.

**A73. The list of limits samples nine rungs, so a limit at 5× reads as 6×.**

- Reproduction: "What breaks first?" on the design of the pass.
  `screens/fresh-what-breaks-first.jpg`.
- Expected: D3.1 asks for the multiplier as a number, with no steps.
- Saw: the list solves the design at 1, 1.5, 2, 3, 4, 6, 8, 12 and 16× (`traffic-sweep.ts`). Each
  row gives the first rung where its node is no longer healthy. The workers reach 100% at 5×, and
  their row says "saturates · 120% — 6×". The pass found 5× by arithmetic.
- Why it matters: "6×" looks exact, and it means "above 4×, and at 6× or below". The persona said
  that it would not write "6×" in the design document.

**A74. The frame of the board scrolls sideways or up, and hides part of the toolbar and the
inspector.**

- Reproduction: not certain. The pass saw it two times, once when it placed cards and once when it
  opened the Issues tab. `screens/fresh-page-shift-sideways.jpg`,
  `screens/fresh-page-shift-issues.jpg`.
- Expected: the frame stays still, and only the camera moves.
- Saw: the first time, the toolbar, the Issues panel and the inspector moved left. Part of
  "Layout" and of the inspector went out of view. The second time, the board almost went out of
  view, the inspector sat at the top, and half the screen was empty. `.workspace` has
  `overflow: hidden`, which still lets the browser scroll it, and the closed inspector sits past
  its right edge (`globals.css`, `ui/sidebar.tsx`). The audit found no call that scrolls it.
- Why it matters: the persona lost the toolbar and the inspector in the middle of a task.
- Repaired, added 2026-12-13: after `f9ba6181`, the frame of the board cannot scroll, so the
  toolbar and the inspector stay in view.

**A75. "Lay the design out by flow" can do nothing, and then says nothing.**

- Reproduction: the design of the pass, with its cards placed by hand. Click "Lay the design out
  by flow".
- Expected: the cards move into the order of the calls, or the board says why not.
- Saw: nothing changed. The control does nothing with fewer than 2 nodes, on a board that is
  already in order, or when no clear place is near. In the last case the arrange returns
  `refused`, and the control drops it with no message (`auto-layout-control.tsx`). The pass saved
  no screenshot, because nothing changed on the screen.
- Why it matters: the persona cannot tell a refusal from a board that is already in order.

**A76. No input that a mouse user tries zooms the board, and nothing on screen says how.**

- Reproduction: on any design, turn the mouse wheel, or press `-` or `+`.
- Expected: the wheel zooms, as on a map, or the legend says how to zoom.
- Saw: the wheel pans. Ctrl or Cmd with the wheel zooms, and so does a pinch
  (`viewport-controls.ts`). No key zooms, and the only camera control on screen is "Frame the
  whole design ⇧1". The pass could not zoom out, and placed cards in a crowded view. The pass
  saved no screenshot of it.
- Why it matters: a first-time user with a mouse does not find the zoom.
- Repaired, added 2026-12-13: `8fed72a6` (Phase 59 step 4, 2026-12-08) added Ctrl or Cmd with
  plus or minus, which zoom about the middle of the board, and the toolbar buttons Zoom in and
  Zoom out. After `474a8e4d`, the legend names the wheel pan, the Ctrl wheel zoom at the pointer,
  the pinch zoom and the keys.

**A77. A placement opens the inspector, and the inspector covers the right fifth of the board.**

- Reproduction: close the inspector, then place a card from the palette near the right edge of the
  board.
- Expected: the card goes where the pointer is.
- Saw: the pass said that the right fifth of the screen never took a card, even with the inspector
  closed. No code refuses that region. A placement opens the inspector (`workspace.tsx`), and the
  inspector is 360 px wide, over the right edge of the board (`globals.css`). A click there lands
  on the inspector. The pass saved no screenshot of it.
- Why it matters: the persona closed the inspector to get room, and the placement opened it again
  under the pointer.
- Repaired, added 2026-12-13: after `aca5574d`, a card in hand does not open the inspector. A
  placement near the right edge lands under the pointer, and the placed card then opens it. After
  `090df404`, a selection that the inspector covers moves the board to the left, until the
  selection is clear of the inspector. After `dc1a2536` and `17a3d2b7`, a toast with Undo shows
  when an edge stops a request type and when the user applies a fix. After `0afa2f54`, the pan
  clear of the inspector needs no sidebar around the board.

**A78. The ticks of the traffic slider have no labels, and a row of the list does not move the
slider.**

- Reproduction: click "What breaks first?", then find the slider above the list.
  `screens/fresh-slider-ticks.jpg`.
- Expected: each tick says its multiple and its node, and a click on a row sets the traffic to
  that multiple.
- Saw: the slider runs from 0× to 16× on a straight scale, so 1× and 1.5× sit close together at its
  left end. A tick appears for each node that gives way, with its label only in `title` and
  `aria-label` (`headroom.tsx`). A click on a tick moves the slider, and a click on a row does not.
  The pass aimed at the first tick and got 5.75×, with 74% errors.
- Why it matters: the persona cannot go to the traffic where a node gives way and see the board
  there.

**A79. A state word sits beside a figure of load, and nothing says where each state starts.**

- Reproduction: select any node, and read the first row of the inspector. Then open "What breaks
  first?". `screens/fresh-what-breaks-first.jpg`.
- Expected: a state word, and a figure that belongs with it.
- Saw: the inspector prints the state and the usage in one row, for example "Healthy 65%", where
  65% is how busy the node is (`node-panel.tsx`). The list says "starts shedding · 98%" for one
  node and "saturates · 120%" for another. A node sheds above its own limit, 95% for the Worker,
  and saturates at 100% (`node-state.ts`). Neither place says so.
- Why it matters: "Healthy 65%" reads as 65% healthy. The persona read "starts shedding" and
  "saturates" as two thresholds with no explanation.

**A80. The new-design dialog marks the chosen place with a tint only, and warns in red that the
browser may clear the design.**

- Reproduction: `/designs`, "New design".
- Expected: the chosen place is clear at a glance, and a warning says what the user can do.
- Saw: the chosen place has a light tint, with no border and no check (`new-design.tsx`). The pass
  zoomed in to be sure. Under "This browser", red text says "This browser refused the storage
  permission, so it may clear this design when it needs the space." The browser refuses
  `persist()` for this page, and the dialog offers no step that changes that.
- Why it matters: the first dialog of a new user shows a red warning about lost work, and nothing
  to do about it. Invariant 12 asks the app to say so, and the words give the user no next step.

## Step 7: performance

### Before it parked

**The stress designs exist.** `testbeds/product-audit/generate-stress-designs.ts` writes nine
designs to `testbeds/product-audit/stress/`. They are a tree of 25, 100, 250, 500 and 1,000 nodes,
a chain of 20 calls, and one service that calls 50 stores. The last two are a loop of 5 services
that retry, and a tree of 25 nodes with 20 request types. The tree is the one that `pnpm bench`
times, with 216 units between rows, because a card is 192 units high. The product owner approved
a push of the nine designs to the branch `perf-stress` of the audit repository, and `8f9f236` holds them.

**The demo stopped.** The 27 containers of the demo used approximately 28% of the CPU, so the audit
stopped them before any measurement. `docker compose -p opentelemetry-demo start` starts them again.

**A production build, and a session for it.** `pnpm build` and `pnpm start -p 3001` ran, with
`AUTH_URL` set to the port of the build. Google refused a sign-in in a browser that Playwright
launched. So the product owner signed in with GitHub in an ordinary Chrome window, and
`perf-sign-in.ts` then saved the session. The production build accepts that session, because a
cookie belongs to the host and both servers read the same `AUTH_SECRET`. The designs page there
shows no GitHub connection (A81).

### The Playwright project

`pnpm test:perf` builds the app, then runs `playwright.perf.config.ts` with one worker, so that no
measurement shares the CPU with another. The production build runs on port 3001. The dev server on
port 3000 makes the session: its developer sign-in sets a cookie that the production server reads.
Headless Chromium draws WebGL in software unless it gets the flags for the GPU, so the project
starts Chromium with the flags for Metal. Each run writes its WebGL renderer above its table, and
the tests assert no figure.

Each tree seeds once, through the design-file import, and the workspace empties after it. Each
measure runs five times. Open time goes from the navigation to a drawn board: the canvas exists and
two frames passed. Frame time samples 5 seconds of frames while the traffic animation runs, with no
input. The test reads the heap after a forced garbage collection. The first run drew WebGL in
software, with SwiftShader, and this note does not use its frame times.

### The first measurements, on 2026-09-13

Chromium 151.0.7922.34 on an Apple M3 with 24 GB, and WebGL on "ANGLE Metal Renderer: Apple M3".
The raw figures are in `testbeds/product-audit/perf-2026-09-13/`.

| Measure                       | 25 nodes | 100 nodes    | 250 nodes | 500 nodes  | 1,000 nodes | Target   |
| ----------------------------- | -------- | ------------ | --------- | ---------- | ----------- | -------- |
| Open time, median             | 182 ms   | failed (A84) | 3,334 ms  | 11,671 ms  | crash (A83) | 2,500 ms |
| Open time, worst              | 248 ms   | —            | 3,355 ms  | 12,254 ms  | —           | 2,500 ms |
| Frame time, median frame      | 16.7 ms  | 83.2 ms      | 399.9 ms  | 1,416.7 ms | —           | 16.7 ms  |
| Frame time, worst frame       | 17.7 ms  | 100.0 ms     | 433.3 ms  | 1,500.8 ms | —           | 16.7 ms  |
| Heap after collection, median | 25.4 MB  | 108.4 MB     | 496.5 MB  | 2,162.8 MB | —           | —        |
| Heap after collection, worst  | 27.1 MB  | 109.8 MB     | 650.1 MB  | 2,165.8 MB | —           | —        |

**Up to 25 nodes, the board meets its targets.** It opens in 0.18 seconds, and each frame takes the
16.7 ms of the target.

**From 100 nodes, frame time and the heap grow faster than the number of nodes (A82).** From 100 to
250 nodes, the number of nodes grows 2.5 times, the frame time 4.8 times, and the heap 4.6 times. At
250 nodes, the size that U5 promises, a frame takes 400 ms and a design opens in 3.3 seconds. So
O6.1 fails. A tree of 1,000 nodes crashes the tab (A83).

### The second measurements, on 2026-09-14

`tests/perf/interaction.spec.ts` measures what a user does on the board. Before each measure, the
test pauses the traffic animation with the button on the traffic bar. So each figure is the time of
the board and not the time of the animation, which the first measurements have. Each tree seeds
one time, and each measure runs five times, as in the first measurements.

The measures run in order on the page that the seed opened, with no reload between them. A reload
soon after a write can open the design as "No branch main" (A84).

A wrapper on the solve worker starts before the app loads. It records the time of each request and
each reply, and the time of the second frame after each reply. At that frame the board shows the
answer. The wrapper does not change a message.

- **Pan and zoom.** For 5 seconds, the mouse wheel pans and zooms the board, and the sampler records
  each frame. A plain wheel pans, and a wheel with Control zooms. The board draws only after a step,
  so most frames in the sample draw nothing.
- **Edit to answer.** The test types a new p50 service time for one App Server in the inspector.
  The time goes from the edit to the frame that shows the answer. The note also gives the round trip
  of that solve.
- **Arrange.** The test presses the arrange button. The time goes from the click to the frame that
  shows the new layout. An undo then puts back the old layout for the next run.
- **Answer lag, traffic drag.** For 5 seconds, the slider moves one step of 0.25 on each frame, from
  1× to 4× and back. The lag of a value goes from the frame that shows the value to the frame that
  shows its answer. The worker skips a value when a newer value waits, so that value has no lag.
- **Headroom ladder.** The test opens the traffic panel and asks what breaks first. After that, each
  edit starts a new ladder of nine solves, and the note gives the round trip of each ladder. This
  measure runs last, because after the ask each edit also solves a ladder.
- **The slow run.** The same measures run again at 250 nodes, with the CPU slowed 4× through the
  protocol. The slow run also measures open time and the frame time of the animation.

The run allows one retry of each test, because A84 can stop a design from opening. Playwright marks
a test that passed on its retry as flaky, and this note counts them.

Chromium 151.0.7922.34 on the same M3, and WebGL on "ANGLE Metal Renderer: Apple M3". All 29 tests
of the main run passed on the first try, and the five drag tests passed on the first try too. The
raw figures are in `testbeds/product-audit/perf-2026-09-14/`.

| Measure                                | 25 nodes | 100 nodes | 250 nodes  | 500 nodes  | 250 nodes, CPU 4× | Target  |
| -------------------------------------- | -------- | --------- | ---------- | ---------- | ----------------- | ------- |
| Frame time, pan and zoom, median frame | 16.7 ms  | 16.7 ms   | 16.7 ms    | 16.7 ms    | 16.9 ms           | 16.7 ms |
| Frame time, pan and zoom, worst frame  | 17.8 ms  | 117.3 ms  | 467.2 ms   | 1,882.4 ms | 1,633.8 ms        | 16.7 ms |
| Edit to answer, median                 | 31.7 ms  | 89.8 ms   | 460.3 ms   | 1,646.1 ms | 1,617.7 ms        | 100 ms  |
| Edit to answer, worst                  | 40.1 ms  | 96.4 ms   | 465.4 ms   | 1,704.8 ms | 1,692.7 ms        | 100 ms  |
| Solve round trip, median               | 4.1 ms   | 81.0 ms   | 445.1 ms   | 1,643.8 ms | 1,617.0 ms        | —       |
| Solve round trip, worst                | 13.6 ms  | 91.1 ms   | 454.6 ms   | 1,708.7 ms | 1,687.1 ms        | —       |
| Arrange, median                        | 26.7 ms  | 20.9 ms   | 111.3 ms   | 314.7 ms   | 423.4 ms          | —       |
| Arrange, worst                         | 28.2 ms  | 30.6 ms   | 135.1 ms   | 325.6 ms   | 458.8 ms          | —       |
| Answer lag, traffic drag, median       | 32.8 ms  | 159.4 ms  | 825.2 ms   | 2,949.2 ms | 4,066.7 ms        | 100 ms  |
| Answer lag, traffic drag, worst        | 34.0 ms  | 264.3 ms  | 1,283.5 ms | 4,679.2 ms | 4,947.4 ms        | 100 ms  |
| Headroom ladder round trip, median     | 11.8 ms  | 88.2 ms   | 434.1 ms   | 1,663.2 ms | 1,688.0 ms        | —       |
| Headroom ladder round trip, worst      | 16.7 ms  | 115.3 ms  | 454.7 ms   | 1,733.2 ms | 1,784.8 ms        | —       |

**A pan costs a full redraw, and the median frame hides it.** The board draws only when something
changes, so between two wheel steps each frame is empty and takes 16.7 ms. The median counts those
empty frames. The worst frame is the redraw after one step: 467 ms at 250 nodes. The pan profile
below shows the same cost for a pan as for a zoom. An earlier version of this note said that a pan
keeps 60 frames each second, and that was wrong.

**A85: a pan, a zoom, an edit and a headroom ladder each cost one long frame, and that frame grows
with the design.** At each size, their figures are near each other. They are approximately 90 to 120
ms at 100 nodes, 430 to 470 ms at 250 nodes and 1.6 to 1.9 seconds at 500 nodes. They are in the
same range as the frame of the traffic animation in the first measurements: 83 ms, 400 ms and 1.4
seconds. At 250 nodes, an edit shows its answer after 460 ms, more than four times the target.

**The solver is not the long part.** At 100 nodes, three of the five solve round trips took 81 to
91 ms, and two took 6 to 7 ms each. All five edits took approximately 90 ms to show the answer. So
the main thread was busy for approximately 80 ms, and a reply that came during that work waited for
it. At 251 nodes, `scope-solver-performance.md` gives 11 to 25 ms for a solve, and 445 ms is the
round trip in this run. The A82 profile below finds that work.

**Arrange costs less than an edit.** Arrange moves each card, but at 250 nodes it takes 111 ms, a
quarter of the time of an edit. At 500 nodes it takes 315 ms, a fifth of an edit. The plan sets no
target for arrange.

**A86: the board falls behind a traffic drag from 100 nodes.** At 25 nodes, each answer shows 33 ms
after its value, two frames after the reply. The median lag grows to 160 ms at 100 nodes and to
830 ms at 250 nodes. At 250 nodes the worst lag is 1.3 seconds, so the board answers a position that
the slider left a second before. At 500 nodes the median lag is 2.9 seconds, and the worst is 4.7
seconds. The slider is the main control of the product, so this is the lag of the one thing each
user does.

**The slow run is 3.5 to 4 times slower than full speed.** At 250 nodes with the CPU slowed 4×, a
design opens in 12.4 seconds, and at full speed it opens in 3.3 seconds. A frame of the traffic
animation takes 1.6 seconds, and an edit shows its answer after 1.6 seconds. Arrange takes 423 ms at
that speed. During a traffic drag, the median lag is 4.1 seconds. So on a laptop four times slower
than the M3, 250 nodes give approximately the figures of 500 nodes.

**Not measured yet.** The project does not measure memory during 10 minutes of edits, client
JavaScript, git, import, `kzkt check` or the solver alone. The slow run does not measure memory.

### The A82 profile, on 2026-09-14

`tests/perf/profile.spec.ts` profiles the tree of 250 nodes on the production build. First it
samples the live heap while the design opens, because a sample covers only what the page allocates
while it runs. Then it takes four CPU profiles of the main thread: 2 seconds of the traffic
animation, four pan steps, four zoom steps and two edits. The summaries are in
`testbeds/product-audit/perf-2026-09-14/`, as `profile-*.txt`.

The production build minifies its code, so the note matches each hot function to its source by its
code. The score of `covered` over cards, bands and lanes is `clearTurns` in `edge-anchors.ts`. The
loop that strokes each dash is `strokeFlowDashes` in `flow-dashes.ts`.

| Profile                      | Main thread busy | Route choice | Pixi geometry | Garbage collection |
| ---------------------------- | ---------------- | ------------ | ------------- | ------------------ |
| Traffic animation, 2 seconds | 2,137 ms         | 48%          | 32%           | 8%                 |
| Four pan steps               | 1,681 ms         | 49%          | 32%           | 7%                 |
| Four zoom steps              | 1,781 ms         | 45%          | 33%           | 7%                 |
| Two edits                    | 2,152 ms         | 46%          | 31%           | 7%                 |

**Each long frame is one redraw of the whole board.** The board draws only when something changes,
and each draw is a full one: cards, labels, edges and edge labels. So a pan, a zoom, an answer and
each frame of the animation cost the same redraw. In each profile, the route choice takes
approximately half of the busy time, and Pixi's rebuild of Graphics geometry takes a third.

**The route choice runs for each edge on each redraw.** `edge-layer.ts` calls `resolveEdgeAnchors`
on each redraw, and `edge-labels.ts` calls it again when the zoom shows figures. Each call scores up
to 35 candidate routes for each edge against the cards near them. `documentEdgeAnchors` keeps its
result for each design, but the renderer does not use it, because a dragged node has a live
position. The code says that the filter keeps few cards when connected nodes sit near each other,
and half of them when they do not.

**Pixi builds the geometry of each edge again on each redraw.** The board draws its edges into
Graphics in screen coordinates, so each redraw gives new geometry. The animation adds one stroke for
each dash of each edge. The sample of the live heap holds 210 MB, and 94% of it is geometry that
Pixi keeps for Graphics.

**Leads for step 8.** Two changes can make each redraw shorter. The first routes an edge again only
when a node moves or the design changes. The second draws the dashes of the animation without new
geometry on each frame. The audit does not try either one.

## Observations from step 7

| Identifier | Kind   | Severity | Story | Observation                                                                                             |
| ---------- | ------ | -------- | ----- | ------------------------------------------------------------------------------------------------------- |
| A81        | defect | 3        | R1.1  | On a production build over plain HTTP, the app reads no Git provider connection                         |
| A82        | scale  | 2        | O6.1  | Frame time and the heap grow faster than the number of nodes, and 250 nodes draw 2.5 frames each second |
| A83        | scale  | 2        | O6.1  | A tree of 1,000 nodes crashes the tab while the board draws it                                          |
| A84        | defect | 2        | O6.1  | A reload soon after a write opens a local design as "No branch main", in a loop                         |
| A85        | scale  | 2        | O6.1  | A pan, a zoom, an edit and a ladder each hold the board for one long frame, 450 ms at 250 nodes         |
| A86        | scale  | 2        | O6.1  | During a traffic drag, each answer shows late: 160 ms at 100 nodes and 830 ms at 250 nodes              |

**A81. On a production build over plain HTTP, the app reads no Git provider connection.**

- Reproduction: `pnpm build`, then `AUTH_URL=http://localhost:3001 pnpm start -p 3001`. Open
  `/designs` with a session from a GitHub sign-in.
- Expected: the page lists the connected GitHub repositories, as the dev server does for the same
  session.
- Saw: "Nothing connected. Connect a Git provider to read designs out of a repository."
  `connections.ts` reads the cookie `__Secure-authjs.session-token` whenever `NODE_ENV` is
  `production`. Auth.js adds the `__Secure-` prefix only for an HTTPS address, so over HTTP it
  writes `authjs.session-token`. The comment says that both use the same condition, and they do
  not. The audit saved the text of the page, not a screenshot.
- Why it matters: a production build on HTTP, for example on a laptop, signs a user in and shows no
  repository. An HTTPS deployment does not have the problem.

**A82. Frame time and the heap grow faster than the number of nodes, and 250 nodes draw 2.5 frames
each second.**

- Reproduction: `pnpm test:perf`, the trees of 25 to 500 nodes.
  `testbeds/product-audit/perf-2026-09-13/results.jsonl`.
- Expected: O6.1 and U5. A design of 250 nodes is as fast to use as a design of 10.
- Saw: the table in step 7. At 250 nodes, a design opens in 3.3 seconds, a frame of the traffic
  animation takes 400 ms, and the heap holds 497 MB after a collection. From 100 to 250 nodes, the
  frame time grows 4.8 times and the heap 4.6 times, for 2.5 times the nodes.
- Why it matters: the traffic animation runs whenever a design is open, so a pan or an edit waits
  behind frames that take 400 ms each. With the animation paused, each pan, zoom or edit still costs
  one redraw of the same length (A85).
- Profile: at 250 nodes, approximately half of each long frame is the route choice for each edge, and
  a third is the Graphics geometry of Pixi. That geometry is also 94% of the sampled live heap. The
  A82 profile in step 7 has the method.

**A83. A tree of 1,000 nodes crashes the tab while the board draws it.**

- Reproduction: `pnpm test:perf`, the tree of 1,000 nodes.
  `testbeds/product-audit/perf-2026-09-13/tree-1000-crash.md`.
- Expected: the board opens the design, slowly if it must. No journey promises 1,000 nodes, and the
  stress designs go that far to find where the promise stops.
- Saw: "Page crashed" while the test waited for the canvas, in both runs: once with WebGL in
  software and once on the GPU. At 500 nodes the heap held 2.2 GB, so memory is the probable cause.
  The audit did not confirm the cause.
- Why it matters: between 500 and 1,000 nodes the tab stops, and it gives no message.

**A84. A reload soon after a write opens a local design as "No branch main", in a loop.**

- Reproduction: import a design file. Then reload the page of the design less than half a second
  after the board shows. On 2026-09-14 the design did not open six times in six, with the worker
  wrapper of step 7 and without it. After a wait of 2 seconds, the reload opened the design six
  times in six. The first measurements got the same failure one time, at 100 nodes.
  `testbeds/product-audit/perf-2026-09-13/tree-100-open-failure.md`.
- Expected: the design opens, or the board says what went wrong.
- Saw: no board, and a column of toasts that said "No branch main" and "Opened the default branch
  instead". `local-design.tsx` turns any error of `ensureOnBranch` into "missing", so a failed read
  shows as a missing branch. For an address with no branch, the fallback replaces the address with
  itself. The effect then runs again, and the toasts fit a loop.
- Probable cause: LightningFS saves its index of files to IndexedDB 500 ms after the last write, and
  the app never calls `flush()`. So a reload inside that time loses the index of the newest files.
  The timing fits, but the audit did not confirm the cause with a flush.
- Why it matters: a reload soon after an import or an edit looks like a bad link, and the board does
  not open. A later open of the same design worked in the first measurements.

**A85. A pan, a zoom, an edit and a headroom ladder each hold the board for one long frame, 450 ms
at 250 nodes.**

- Reproduction: `pnpm test:perf`, the trees of 25 to 500 nodes in `tests/perf/interaction.spec.ts`,
  and the pan profile in `tests/perf/profile.spec.ts`.
  `testbeds/product-audit/perf-2026-09-14/results.jsonl`.
- Expected: O6.1 and U5. At 250 nodes, an edit shows its answer in 100 ms or less, and a pan or a
  zoom keeps each frame at 16.7 ms or less.
- Saw: at 250 nodes, an edit shows its answer after 460 ms, and a ladder comes back after 434 ms in
  the same run. The worst frame of a pan or a zoom is 467 ms long, as the table in step 7 shows. At
  100 nodes, a solve round trip with no wait takes 6 to 7 ms, and each edit takes 90 ms to show the
  answer. So the long frame is work on the main thread, and the solve is a small part of it.
- Why it matters: at 250 nodes, each edit stops the board for half a second. On a laptop four times
  slower, it stops the board for 1.6 seconds. The A82 profile in step 7 names the work: the route
  choice for each edge and the Graphics geometry of Pixi, on each redraw.

**A86. During a traffic drag, each answer shows late: 160 ms at 100 nodes and 830 ms at 250 nodes.**

- Reproduction: `pnpm test:perf`, the drag tests in `tests/perf/interaction.spec.ts`.
  `testbeds/product-audit/perf-2026-09-14/results.jsonl` and `drag-rerun.md`.
- Expected: the answer follows the slider within 100 ms, the target in the method table.
- Saw: at 25 nodes, each answer shows 33 ms after its value, two frames after the reply. The median
  lag is 160 ms at 100 nodes and 830 ms at 250 nodes. The worst lag is 264 ms at 100 nodes and 1.3
  seconds at 250 nodes. At 500 nodes the median is 2.9 seconds, and with the CPU slowed 4× at 250
  nodes it is 4.1 seconds. Each answer waits for the long frame of A85, and a new value waits for the
  answer before it.
- Why it matters: "Turn traffic up and watch what saturates" is the core use of the product. From
  100 nodes, the board shows a load that the slider does not hold now.

## Observations after the audit

The browser check of Phase 57.5 gave A87 on 2026-12-06. The test with out-of-range values of Phase 63
gave A88 on 2026-12-09. Both came after the triage, so neither has a candidate phase.

| Identifier | Kind     | Severity | Story | Observation                                                                                                       |
| ---------- | -------- | -------- | ----- | ----------------------------------------------------------------------------------------------------------------- |
| A87        | friction | 3        | O2.1  | A number field shows the decimal separator of the language of the browser, and the figure beside it shows a point |
| A88        | defect   | 1        | —     | A solve that throws takes the whole page down, and the board does not come back until a reload                    |

**A87. A number field shows the decimal separator of the language of the browser, and the figure
of the board beside it shows a point.**

- Reproduction: import `tests/journeys/fixtures/otel-demo-traces.jsonl.gz` in Chromium with a
  Portuguese interface, and select `cart`. The check ran the Chromium of Playwright on a Mac with
  the Portuguese language.
- Expected: one decimal separator in one row of the inspector.
- Saw: the field of the observed rate shows "0,125", and the Board column beside it shows "0.125"
  (`screens/inspector-number-field-decimal-comma.png`). The page declares `lang="en"`, and a
  browser context with `navigator.language` at `en-US` shows the same field. So Chromium draws an
  `<input type="number">` in the language of the browser, and not in the language of the page. The
  value is correct: "12.5" and "12,5" typed in the field both store 12.5. Each number field of the
  inspector has the problem. The check did not open Safari or Firefox.
- Why it matters: two separators in one row make two equal figures look different. The kind is not
  `misleads`, because no number is wrong. A user also cannot read "0.125" as a thousands figure.
  The Board column gives three significant digits, so it gives three decimals only after a leading 0.
- Repaired, added 2026-12-13: after `32556940`, a number field of the inspector is a text field
  that shows a point in every browser locale. A typed comma becomes a point. A typed letter is
  refused, and ArrowUp and ArrowDown step by the step of the field.

**A88. A solve that throws takes the whole page down, and the board does not come back until a
reload.**

- Reproduction: on `/try/checkout.fan-out` before `a3166ec4`, select the edge from Checkout API to
  Order records, and type `1e18` into Attempts. The solve throws `RangeError: Invalid array length`.
  After `a3166ec4` the field holds the value to 50, but a design file with `attempts: 1e18` still
  gives the throw on import.
- Expected: the board keeps its last answer, and says that the solve failed on this design.
- Saw: Next's page "This page couldn't load". The path is in two steps. The worker throws, and
  `worker.onerror` in `use-solve-worker.ts` takes that as a worker that cannot load. So the hook
  solves on the main thread from then on. The same solve then throws in the `useMemo` of
  `SolutionProvider`, during the render, and nothing catches it.
- Why it matters: any throw in the solver ends the visit, on a route that a visitor with no account
  can open. The full repair sends a failed answer through the protocol of the worker, and holds the
  last answer. The test with out-of-range values removes the throws that are known. Since `2eaf366a`,
  `src/app/error.tsx` shows the error and offers Try again, Reload, Go back and Home, in place of
  the page of Next.

## Decisions from the review, on 2026-09-14

Before step 8, the product owner went through the results in nine themes, and took the decisions
below. Step 8 uses them to give each observation a candidate phase. A decision says what the
product must do. The solver and the format change only when the phase of a decision lands. A
solver number move still needs the product owner's sign-off on its numbers.

### The importers (A14, A50 to A61)

- **An import derives what the input shows, and marks each guess.** The board still opens and runs
  immediately (invariant 6).
  - The trace import takes the rates from the spans.
  - The client of a manifest import enters at the front door, not at each workload that nothing
    calls (A50).
  - An assumed rate shows as assumed, and a guessed component or edge carries a mark (A52, A53).
  - The preview lists what the import skipped, as Phase 8 decided (A51).
- **A figure that the user types belongs to the user.** An edit removes the figure's `provenance`
  entry, so the figure becomes stated (A61). The user can mark any figure as measured (A14). Each
  figure shows its source, and one control returns it to its default through `unsetParam` (A60).
  The format does not change.
- **Re-import with a diff stays in scope, after the importers are correct** (O7.1, O7.2).

### Comparison (A27, A37, A45 to A49)

- **An option is a file, and a change is a commit.** "Duplicate design" gives an option its own
  file on the same branch (A37). One view compares any two versions: two files, or one file at two
  commits (D4.3, R2.2, R2.3, R4.1).
- **Objectives and accepted risks go in the design file.** An objective is a p99 for a request
  type, or an availability (A45). An accepted risk names a rule, a node or an edge, and a reason
  (A46). The board, `kzkt check` and the CI gate read them. The format gets a new section, so a
  design that does not use it keeps its lower version (FORMAT §8).
- **A shared link pins the commit and the traffic multiplier** (A48). The multiplier is a search
  parameter beside `?branch=`, and the design file does not hold it (invariant 4).
- Parked until comparison exists: the default that the answer depends on most (A49). In scope, with
  no decision: the total cost of a design (A27), and a copy of its figures (A47).

### Settings that say more than the model does (A1 to A3, A5 to A9, A13, A15, A21, A62, A72)

These give six solver changes. Each one lands only after the product owner sees its numbers before
and after, across the corpus.

- **A full thread pool limits throughput, in the model, now** (A2, A3). Concurrency over latency
  becomes a ceiling for each component, as the Realtime Server already has (`MODEL.md` §1.1).
  Throughput and error rate become settings on each component (A1), and that part moves no number.
  The ceiling ties the capacity of a node to the latency of its dependencies through the fixed
  point, so the solve must still converge.
- **The model gets the three behaviours that the help text promises** (A5, A8, A9).
  - Stream partitions limit the consumers, and the consumer of the hot partition gets the key skew
    (A5). For the first time, the capacity of a node depends on a setting of another node.
  - A full queue refuses the overflow and adds a wait of its depth over the drain rate (A8). The
    model has no clock, so the time to fill stays out of reach.
  - The partitioning strategy sets the key skew, as a rule-of-thumb figure with its confidence mark
    (A9).
- **Each component names its own unit for a replica** (A21): a prefix, a point of presence, a
  partition or a share of a quota. Object Store writes scale with prefixes (A6), and replicas do not
  grow a Cold Storage quota (A7).
- **The edge inspector offers `awaited`, the breaker and the fallback** (A13). Backoff and jitter
  stay in the file only, because they add no delay (`MODEL.md` §7).
- With no decision: the service-time field accepts the range of the solver (A62). Later: a sidecar
  that follows the replicas of its service (A15), and a fan-out that accepts a failed call (A72).

### Rules (A4, A10 to A12, A19, A20, A34, A42)

- **A rule reads only the request types that reach the edge in the solve** (A34, A42). One change to
  the shared predicates in `predicates.ts` gives this to each rule.
- **A single-instance rule follows the unit of a replica**, and it fires only where a replica is a
  machine (A10, ADR-033).
- **Three new rules:** a queue with no consumer (A12), an autoscaler at its ceiling that still
  saturates, and outbound shares above 100% (A20). A single load balancer and retries on writes get
  no rule.
- **A priced hop clears the cross-zone warning** (A19), and a nested group counts as membership
  (A11).
- After the thread-pool ceiling lands, the advice of `service.blocked-not-busy` changes (A4).

### Summaries (A17, A23, A25, A26, A28, A40, A73, A79)

- **"What breaks first?" gives the exact multiplier** (A26, A73). A search between the rungs finds
  where each node crosses its limit. That adds solves to the headroom feature and changes nothing in
  the solver.
- **The header gives the p50 and the p99 of each request type** (A28), and names the request type
  of its headline figure.
- **A new edge out of a queue or a stream starts asynchronous** (A40, A69). An edge that a design
  already holds keeps its mode.
- With no decision:
  - shares to one decimal (A23)
  - small rates at their true precision (A25)
  - the latency and the ceiling of Cold Storage on its card (A17)
  - a state word with the limit where the state starts (A79)

### Git, CI and storage (A16, A35, A39, A63 to A68, A81, A84)

- **A conflict keeps the user's work and never forces** (A65 to A67, R4.3). The dialog can always
  close. With uncommitted work, it offers to commit first. "Take theirs" keeps the local commit on a
  backup branch and says so. A change to layout alone opens no dialog.
- **A84 gets an investigation before a fix.** It finds the cause, and whether the loop loses a
  design. The probable cause is the save of the LightningFS index 500 ms after the last write, with
  no `flush()`.
- **Commit messages and pull requests describe the change** (A35, A68). A draft lists only the
  changes since the parent commit, and merges repeated clicks. A pull request gets the figures
  before and after.
- **Open source is the direction, and it waits** (A63). The repository opens after the audit points,
  a readiness pass and a licence review. `ROADMAP.md` holds it under "Not scheduled". The CLI then
  comes from a release of this repository, not from npm.
- With no decision: `kzkt fmt --check <path>` (A16), a fetch control on the repository page (A39),
  and the cookie name over plain HTTP (A81). A64 stays declined (ADR-030).

### Performance (A55, A82, A83, A85, A86)

- **The promise holds at 250 nodes on a typical laptop** (U5, O6.1). The targets hold at 250 nodes
  with the CPU slowed 4×, and the slow run of `pnpm test:perf` is the check. The first two changes
  are in the renderer. One routes an edge again only after a move or an edit. The other draws the
  dashes with no new geometry.
- **Above the size that the board supports, it draws a lighter board and says why** (A83). The
  solve and each figure stay, and the tab does not crash.
- **The traffic animation pauses itself when frames become long** (A82). A note on the traffic bar
  says so, and one click starts it again.
- With no decision: a zoom floor that fits the design (A55). The performance project reports and
  asserts nothing, as `CLAUDE.md` asks, and it runs for each phase that changes the board.

### The first hour (A29 to A33, A36, A41, A44, A69 to A71, A76 to A78, A80)

- **A button on the toolbar and a double-click on the board open the palette** (A44). The legend
  gives Cmd+Shift+P.
- **Zoom gets buttons and keys** (A76). The wheel still pans, and the legend says how to zoom.
- **A new request type takes its share from the traffic that exists, and copies the settings of
  each edge** (A70). Before that, the audit checks A71 again, because the model already holds a
  split of reads and writes as two types.
- **After a pull from a port, the card lands where the pull ends, when that place is clear** (A31,
  PLACEMENT N2). When it is not clear, the card stays in hand, as ADR-038 decides. PLACEMENT §9 and
  ADR-038 get a note.
- With no decision:
  - the names of request types in the derivation (A29), and the `@2` format in the new-design
    dialog (A30)
  - no "below" in the caveats (A33)
  - the inspector at the top for each new selection (A32), and no inspector over a placement (A77)
  - a replica field that takes typing (A36), and product names in the palette (A41)
  - labels on the ticks, and rows that move the slider (A78)
  - a storage warning that offers a next step (A80)

### Board drawing (A18, A22, A24, A38, A43, A74, A75)

- **Arrange keeps the members of each group together** (A22), as the acceptance of Phase 6 asks. A
  node in two groups needs its own rule, and `PLACEMENT.md` needs a story for groups.
- **A design with no positions gets a layout when it opens, and the board writes nothing** (A24,
  A38). The positions go into the file with the first change of the user. The starting design saves
  the position of its client.
- With no decision:
  - arrange says why it moved nothing (A75)
  - the frame cannot scroll (A74)
  - the client inspector drops the backlog and the autoscaler (A18)
  - a name keeps its space (A43)

### Open after the review

- A84 and A71 need a check before their fix.
- Eight decisions can become ADRs:
  - the importer principle
  - objectives and accepted risks in the design file
  - the thread-pool ceiling
  - rules that read the solved traffic
  - a conflict that never forces
  - the promise of 250 nodes on a typical laptop, which changes U5
  - the pull that lands where it ends, in a new ADR that supersedes ADR-038 for that case
  - a layout on open, with no write

## Triage, on 2026-09-14

Step 8 gave each observation a candidate phase, from the decisions of the review. The product
owner went through the phases one by one on 2026-09-14 and agreed each one. `ROADMAP.md` lists
them under "Next up, not started". `JOURNEYS.md` §6 gives each story its result, its observations
and its phase.

The order puts trust first. Work that can lose data comes first. The three phases for numbers that
are wrong or say too much come next. Performance, comparison, the first hour and groups follow
them.

| Order | Phase                                            | Observations                                                              | Size |
| ----- | ------------------------------------------------ | ------------------------------------------------------------------------- | ---- |
| 1     | 53, nothing is lost                              | A16, A35, A39, A65 to A67, A81, A84                                       | M    |
| 2     | 54, the numbers say what they mean               | A11, A12, A17, A19, A20, A23, A25, A26, A28, A34, A40, A42, A69, A73, A79 | M    |
| 3     | 57, the operator's first picture                 | A14, A50 to A54, A56 to A61                                               | L    |
| 4     | 56, components behave like the product they name | A1 to A10, A13, A21, A62                                                  | L    |
| 5     | 55, the board keeps up                           | A55, A82, A83, A85, A86                                                   | L    |
| 6     | 58, two options side by side                     | A27, A37, A45 to A48, A68                                                 | L    |
| 7     | 59, the first hour                               | A29 to A33, A36, A41, A44, A70, A71, A76 to A78, A80                      | M    |
| 8     | 60, groups hold their members                    | A18, A22, A24, A38, A43, A74, A75                                         | M    |

Five observations have no phase. A49 waits for phase 58, and A63 waits with open source
(`ROADMAP.md`, "Not scheduled"). A15 and A72 come later, and ADR-030 declined A64.

Eleven stories that do not hold have no phase yet, because no decision of the review covers them.
They are O1.3, O1.5, O3.1, O4.1, O4.3, O5.1, O5.2, O6.2, O6.4, R1.2 and R6.1. O7.1 and O7.2 follow
phase 57, because the review kept re-import in scope. D2.4 and D2.5 rest on limits that `MODEL.md` already lists.

### What each phase agreed

- **53, nothing is lost.** "Take theirs" keeps the local commit on a local backup branch, named
  like `main-mine-3f2a1c9`, and does not push it. The dialog names the branch and offers to push
  it or delete it. If A84 loses designs, recovery is part of this phase. The phase is done when
  the 2-second wait after the seed in `tests/perf/measure.ts` can go.
- **54, the numbers say what they mean.** The three new rules report findings for one release
  before they can fail a build. "What breaks first?" gives its multiplier to the step of the
  slider, 0.25×, so a row moves the slider exactly there. The D3.1 and D3.3 journeys stop being
  `test.fail`.
- **57, the operator's first picture.** A manifest import assumes a rate that the design holds,
  and the header marks the rate as assumed. The trace import records the observed p50 and p99 of
  each service, and the board shows them beside its own figures. The observed figures are a
  format addition. The O1.1 Redis, O1.4 and O1.2 broker journeys stop being `test.fail`.
- **56, components behave like the product they name.** The six solver changes land in two
  passes. The thread-pool ceiling lands alone first, and the other five follow together. Each pass
  shows the product owner its numbers before and after, and lands after sign-off, not before. Each move
  goes into the header of `tests/simulation/solver-parity.test.ts`.
- **55, the board keeps up.** The board draws in world coordinates, so a pan moves the world
  instead of a full redraw. The lighter drawing starts when frames become slow, on a design of any
  size. A large design starts light for its first draw, because the crash at 1,000 nodes came
  during the first draw.
- **58, two options side by side.** The comparison view starts as a table: the figures of the two
  versions side by side, with the difference. A button opens either version on the board. An
  objective can state the multiplier that it must hold to, and it means 1× when it states none.
- **59, the first hour.** The D1.3 and D2.2 journeys stop being `test.fail`, and step 6's fresh pass
  runs again at the end. The target for that pass is option W in under 10 minutes, against 22
  minutes in the audit. A new ADR supersedes ADR-038 for a pull from a port.
- **60, groups hold their members.** A node in two groups sits where the two groups meet, and the
  two panels overlap around it. PLACEMENT gets stories for groups before the build starts.

## Steps

1. **Personas and journeys.** Write them, then the product owner reviews them.
2. **The mental-model tables, the coverage matrix and the filler design.** Read the 19
   components and the 19 rules from the registry, then check each one on the board. Done on
   2026-09-11.
3. **The decision maker's journeys**, on the two decision pairs. Write the prediction for each
   pair before the board opens. Done on 2026-09-11.
4. **The operator's journeys**, on the OpenTelemetry demo, which runs on this machine. Done on
   2026-09-12, except O6.1, which step 7 measures.
5. **The reviewer's journeys**, on a checkout design in a repository. A push to GitHub needs the
   product owner's approval first. The product owner approved two pushes to the audit repository. Done on
   2026-09-12.
6. **The pass with no knowledge of the code**, on D1 to D3. Done on 2026-09-12.
7. **Performance**, on the stress designs and on the demo. Parked on 2026-09-13. The Playwright
   project measured open time, frame time and the heap the same day. On 2026-09-14 it measured the
   interactive measures and the slow run, and a profile named the work in each long frame. Git,
   import, client JavaScript, `kzkt check` and memory during edits wait.
8. **Triage.** Give each observation a candidate phase, from the decisions of the review. Add the
   section on where today's app differs to `JOURNEYS.md`. Done on 2026-09-14: eight candidate
   phases, 53 to 60, in `ROADMAP.md`, and a phase for each story in `JOURNEYS.md` §6. The
   measures that step 7 did not take are part of phase 55.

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

- **Two copies of each audit design.** The audit repository holds the designs that the
  app opens, and `docs/evidence/testbeds/product-audit/` holds their source. A change to one
  copy goes to the other in the same step. The GitHub App `kzkt-dev` has access to the
  repository from 2026-09-11.
- **A2 and A3 are solver number moves.** A repair of either one changes numbers in the corpus, so
  it needs the product owner's sign-off. Phase 56 holds them in its first pass, and they land after
  that sign-off, not before. The audit does not repair them.
