# The product audit: three personas, three kinds of system

_Started 2026-09-11. This note holds the scope and the method. The observations follow as the
audit runs._

## Status

The product owner decided the scope on 2026-09-11, and reviewed this plan and the stories in
`docs/reference/JOURNEYS.md` the same day. No design exists yet, and this note holds no
observation yet. Step 2 is next.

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

## Steps

1. **Personas and journeys.** Write them, then the product owner reviews them.
2. **The mental-model tables, the coverage matrix and the filler design.** Read the 19
   components and the 19 rules from the registry, then check each one on the board.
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
- **A GitHub repository for the reviewer.** Step 5 pushes to a real remote, so the product owner
  chooses the repository.
