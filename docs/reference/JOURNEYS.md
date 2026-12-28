# Journeys: what each persona must be able to do

**Canonical for what a user must be able to do.** It defers to `GLOSSARY.md` for the name of each domain term.

**Scope: what a user must be able to do, from the user's side.** A story here says what a user
needs. It does not describe today's app, and it does not say how the UI does it. §6 says where
today's app differs, and the audit fills it in.

**Layout is out of scope.** The section Placement of `UI.md` (§7) holds the stories for where a
card sits and how an edge runs. This file does not repeat them. When a journey places cards, it
cites a Placement story by its number, for example N2 or E4.

**A story appears one time.** When a journey needs a story that another persona already has, it
cites that story, for example D3.1. Its own stories cover only what is different for its persona.

Stories have numbers, so that a commit or an observation can name one. The letter is the
persona: D for the decision maker, O for the operator, R for the reviewer. The first number is
the journey and the second is the story, so D3.2 is the second story of the decision maker's
third journey.

## 1. Three personas, one for each claim the product makes

The three personas are developers on a team that runs a production system. Each one must decide
something about that system, and each one wants numbers before the team builds. None of them
learns system design, and none of them practises for an interview (ADR-007).

The product makes three claims, and each persona tests one of them:

| Persona            | The claim that the persona tests                                                                     | Where the claim is |
| ------------------ | ---------------------------------------------------------------------------------------------------- | ------------------ |
| The decision maker | On registry defaults, the board reasons correctly: ratios, orderings, and which part saturates first | `CLAUDE.md`        |
| The operator       | On measured figures, the same arithmetic sizes a system, with the errors that `MODEL.md` §10.2 lists | ADR-006            |
| The reviewer       | A design is a living document in a git repository, and a change to it is a change you can review     | ADR-028            |

## 2. Six principles that every journey shares

- **U1 — The answer is always there.** I never configure a node before I see a result. An
  incomplete design gives a less certain answer, and never no answer.
- **U2 — Each number says what it rests on.** With no click, the board says how much of the
  answer rests on registry defaults. Each figure says what it rests on in one click. The board
  never implies more than the model can say.
- **U3 — I can check every number.** For each figure, I can see the calculation behind it, in the
  names that the inspector uses.
- **U4 — The board uses my words.** Components have the names that I use at work. The states and
  the warnings use the words of an on-call engineer.
- **U5 — The board is never slower than I am.** An edit gets its answer before I look for it, and
  pan and zoom follow my hand. Both stay true at 250 nodes, the size of a medium platform.
- **U6 — Each component behaves like the real product that it names.** A setting that I expect
  on the real product is on the component. It moves the numbers in the same direction as on the
  real product. Where the model differs from the product, the component says so.

The five layout principles in Placement §1 of `UI.md` also apply to each journey that places cards.

## 3. The decision maker: compares options before the team builds

**Who they are.** A tech lead or a staff engineer. They must choose between two or three designs
for a new service, or for a large change to one. The team has not built it yet. They write the
choice in a design document, and other engineers review it.

**What they bring.** An estimate of the peak traffic, from product estimates or from a system
near the new one. The split between reads and writes. Experience of the components. They have no
measurements of the new system, because it does not exist.

**What they use today.** A spreadsheet and arithmetic on paper. For a large decision, a prototype
of each option under a load test. The board must give the answer faster than the prototype, and
give the reason with it, which the spreadsheet does not.

**What they must leave with:**

- Which option holds the expected peak, and by how much.
- In each option, which part saturates first, and why.
- The relative cost of each option.
- The risks of each option.
- Evidence that another engineer can check.

**What makes them stop using the board.** A number that looks exact and rests on a default. A
component that does not behave like the real product. A comparison that takes longer than the
same comparison in a spreadsheet.

**Questions they ask.** "Kafka or SQS between orders and fulfilment?" "Fan-out on write or on
read for the home feed?" "A cache in front of Postgres, or two read replicas?" "Call the payment
provider synchronously, or through a queue?"

**The audit tests these journeys** on the two decision pairs: the home feed and checkout.

### D1. The first option: from nothing to a running design

Goal: a design of the first option that runs, and that I trust enough to compare.

**D1.1. From my first sign-in to my first answer, I need no documentation.**

- I reach a board with a design that runs in less than one minute after my sign-in.
- I can start a design before I connect a repository.
- The board explains its own marks where I see them: its badges, its colours and its states.

**D1.2. I start a design with no setup, and the first node that I place already shows figures.**

- I start from an empty design, or from a starter that is near my system.
- A new design needs a name at most. No form asks for more.
- The first component that I place shows its figures immediately (U1).

**D1.3. I find each component by the name that I use at work.**

- When I type "Postgres", "Redis", "Kafka", "SQS", "Nginx", "S3" or "Elasticsearch", the palette
  offers the matching component.
- A generic component, for example a SQL store, says which real products it describes.
- If no component matches, the palette says so. It does not show an empty list with no reason.

**D1.4. I connect the components in the order that a request travels.**

- When I pull from a node, the component that I need next is near the top of the list.
  Placement N2 in `UI.md` holds the gesture.
- With no click, I can tell which of three kinds an edge is:
  - a synchronous request
  - a message that the caller does not wait for
  - a message that the caller waits for, as in a request and a reply over a queue
- The timeout and the retries of an edge are one click away (U2).
- I change a synchronous edge to an asynchronous one in one step.

**D1.5. I see what each component assumes before I trust its numbers.**

- Each figure says if it rests on a registry default or on a figure that I gave (U2).
- The summary of a component says what it does not model, for example that a cache does not help
  writes.
- The defaults describe a real product at a real size, not a teaching example (U6).

**D1.6. I add a dependency that my team does not run.**

- For example, a payment provider or an email API.
- I give its latency, its rate limit and its error rate.
- The board treats its rate limit as a hard limit, because I cannot add replicas to it.

### D2. The workload: the traffic that the option must serve

Goal: a workload that describes the peak in the terms that I use at work.

**D2.1. I give the peak rate and the split between reads and writes, and each number on the
board follows.**

- I give the rate in requests per second.
- I give the share of writes.
- The board shows the new answer in the same step (U5).

**D2.2. I describe each request type separately, with its share of the traffic and its path
through the system.**

- Each request type has a name, a share, and a kind: read or write.
- I see which nodes each request type reaches.
- One request type can take a path that another does not. For example, search requests go to the
  search index, and product-page requests do not.

**D2.3. I add traffic that does not grow with users, for example a nightly batch at a fixed
rate.**

- The traffic factor does not scale it.
- The board shows it apart from the traffic that grows.

**D2.4. I say how the traffic splits and multiplies at a node.**

- I set the hit rate of a cache. The misses continue to the next node.
- The hit rate follows the size of the working set and the memory of the cache. When the working
  set does not fit, the hit rate falls, and the load on the store behind the cache increases.
- I set a fan-out on an edge: one request at the source becomes N requests at the target.
- I set the share of requests that take one edge. For example, 10% of product-page requests call
  the recommendation service.

**D2.5. Where size matters, I give the size of a request or a response.**

- For example, image uploads to an object store, or video from a CDN.
- The size changes the numbers where bandwidth is the limit.

### D3. The limit: where the option saturates first, and why

Goal: for this option, the part that saturates first, the traffic at which it saturates, and the
reason.

**D3.1. I see the first node that saturates, and the traffic factor at which it saturates.**

- I do not increase the traffic step by step to find it.
- The board marks the node, and gives the multiplier as a number.
- The board also gives the second and the third node to saturate, so I know how far away the
  next limit is.

**D3.2. I see what happens after the first node saturates.**

- Each node says its state in the words of an on-call engineer (U4).
- I see where requests wait in a queue, where they time out, where they retry and where the board
  rejects them.
- Each edge says what share of its requests fail, and why.
- On an asynchronous path, I see the queue depth, the lag, and if the consumers are fast enough.

**D3.3. I read the latency that a user sees, at the median and at the tail.**

- I see the p50 and the p99 for each request type, from the client to the last node.
- I see the chain of requests that sets the p99.
- I see which node adds the most time to that chain.

**D3.4. I ask why a number has its value, and the board shows the calculation (U3).**

- For each figure on a node or an edge, I open its derivation: the equation, its terms, and the
  edges that contributed.
- The derivation uses the names that the inspector uses.
- The derivation says which terms are defaults and which are my figures (U2).

**D3.5. I change the size of a component and see how far the limit moves.**

- I change the replicas or the capacity of a node, and the limit moves in the same step.
- A change in replicas changes the capacity and the cost together.
- I say that a node autoscales between a minimum and a maximum number of replicas, and the limit
  and the cost follow.

**D3.6. I give my targets, and the board says if the option meets them.**

- A target is a p99 for a request type, or an availability for the whole design.
- The board says the highest traffic factor at which the option still meets each target.

**D3.7. I say which zone or region each node runs in, and a request that crosses a boundary pays
the network time.**

- I compare one region with two, and see the effect on the p99 and on the cost.
- I give the network time between two zones or two regions. If I do not, the board uses a
  default and says so (U2).
- The timeout of a request includes the network time, as it does in production.

### D4. The other options: build them, and compare them

Goal: a comparison of the options under one workload. It says which one holds, and what each one
costs.

**D4.1. I copy the first option and change only the part under decision.**

- The copy keeps the workload, the layout and the settings of the first option.
- The copy has its own name, and I can open each option at any time.
- I make a third option the same way.

**D4.2. I run all the options against the same workload.**

- A change to the workload applies to every option, or the board tells me that the workloads
  differ.
- The options solve at the same traffic factor.

**D4.3. I compare the results of the options side by side.**

- For each option: the first node to saturate and its multiplier, the p99 of each request type,
  the availability, and the cost.
- For each figure: the difference between the options, as a number and as a direction.
- I see each option from 1× to its limit, and the multiplier at which one option becomes better
  than another.

**D4.4. I see what differs between any two options, as a list of changes.**

- The nodes and edges that one option has and the other does not.
- The settings that differ, with both values.
- A change to the layout alone does not appear as a change to the design.

**D4.5. I compare the cost of the options.**

- The cost of each option at the same traffic.
- The cost of each option at its own limit.
- The cost is in one unit, and I can convert it with a rate that I give (ADR-020).

**D4.6. I remove one replica from each option, and see which option survives a lost machine.**

- The board shows the new limit and the new state of each node.
- Before I remove anything, the board says which nodes have no second replica.

**D4.7. I see which inputs the decision depends on most, so I know which figure to measure
first.**

- For each option, the board names the defaults that move the result the most.
- The board says if a realistic change to one default reverses the decision between the options.
- When I measure that figure and give it, the result rests on one default fewer (U2).

### D5. The risks: what the board sees and I missed

Goal: the risks of each option. Each risk has a reason and a way to remove it.

**D5.1. The board warns me about a risk that I did not think of, and says why it matters.**

- The warning names the node or the edge, the risk, and the evidence from the solve.
- The warning appears only when the risk is real (ADR-033).
- The warning says what to change, in the words of my design.

**D5.2. I apply the fix that a warning proposes, see its effect, and revert it if I do not
agree.**

- Before I apply it, the board shows what the fix changes and which numbers it moves.
- The fix is one step, and one undo reverts it.

**D5.3. I accept a risk on purpose, and the warning stops for that node or edge.**

- I say why I accept it, and the reason stays with the design.
- A reviewer sees which risks I accepted, and why.

**D5.4. I add timeouts, retries and a fallback to a request, and see if they help or make things
worse.**

- A retry with no timeout gets a warning.
- A retry against a saturated target shows the extra load that the retries add.
- A fallback shows the share of requests that it serves.
- I see if a circuit breaker on the request opens at this traffic (ADR-018).

### D6. The decision: the evidence that my reviewers need

Goal: the evidence for my choice, in a form that other engineers can check.

**D6.1. I put the figures of each option into my design document as a table.**

- I copy the main figures of each option as a table, with no figure typed again by hand.

**D6.2. A reviewer opens each option and sees what I saw.**

- The reviewer opens the same design, at the same workload and the same traffic factor.
- The reviewer does not rebuild anything.
- The link opens the exact version that I measured, even after the design changes.

**D6.3. The evidence says what the numbers rest on.**

- The table says which figures are defaults (U2).
- The evidence states the limits of the model that apply to this design. For example, a breaker
  cannot trip over time, because the model has no clock.

### D7. Before an account: a design, a scenario, a file

Goal: the first answer of D1 with no account. This browser keeps the work in "Shared in this
browser". I need an account for two things: to keep the work private, and to push it (ADR-047).
I am the decision maker, before my first sign-in.

**D7.1. I start a design with no account.**

- From the menu, I start a design or a starter. No form asks for an account.
- The menu lists my last three designs under "Continue". Before I have a design, there is no
  "Continue".
- A design from a starter gets a drawn name, as any new design does. It has no description.
- "New design" opens a window over the start page. It has a drawn title, and the places where the
  design can be kept. Nothing exists before "Create". "Cancel" and Escape make nothing.
- A dice button at the end of the title field draws another title.
- A design from a starter opens at once, with no window.
- From a new board, Back leads to the start page with no window.
- The back control returns me to the menu.
- Each route that is not for a visitor sends me to sign in.
- Tests: `tests/journeys/t1-a-design-with-no-account.spec.ts`, "starts a design from the menu,
  edits it, and finds it again after a reload, in another tab and in the list". `tests/components/starting-design.test.ts` has the name and the description of a
  design from a starter. `tests/app/proxy.test.ts` has the routes that need an account.

**D7.2. This browser keeps my design.**

- An edit is still there after a reload, when the bar says that the edit is in the working tree.
- Another tab of this browser opens the design.
- I reach "Shared in this browser" from the menu, and its list shows the design. Home returns me
  to the menu.
- I rename the design, and its address follows. The board refuses a name that another design here has.
- An address from before ADR-047 goes to the shared store.
- Tests: the same spec, "keeps an edit across a reload once the bar says it is in the working
  tree", "opens the design in another tab of this browser", "reaches the shared store from the
  menu, sees the design there, and Home goes back", "renames a design, and its address follows with
  no reload", "is refused a name that another design here has" and "follows an address from before ADR-047 to the shared store".

**D7.3. I open a scenario with no account, and this browser keeps my attempt.**

- I open a scenario from the menu. A reload keeps my attempt, and another tab opens it.
- A scenario with no starter has one button, "Open the scenario". It has no "Open as a design".
- Each row shows the nodes of its starter as discs, in the order of the starter, and the number of nodes. A scenario with no starter shows the client alone, and says that I build the rest.
- I submit the attempt, and the issues show.
- I open the starter of a scenario as a new design, with its issues and with no objectives. It has a
  drawn name, and the title of the scenario is its description.
- Tests: `tests/journeys/t2-a-scenario-with-no-account.spec.ts`, "opens a scenario from the menu,
  submits it, and then sees the issues" and "keeps an attempt across a reload once it is written, and
  another tab opens it". `tests/journeys/d5-fix.spec.ts` starts from the starter of a scenario.
  `src/stories/app/ScenarioList.stories.tsx` and `src/stories/app/ScenarioCrests.stories.tsx` have the
  rows, and `tests/components/scenario-page.test.tsx` has the page of a scenario with no starter.

**D7.4. I import a design file with no account.**

- The shared store keeps the design under the name of its title.
- I can download a plain design file that the import form reads.
- Tests: the t2 spec, "imports a design file into the shared store, named by its title". The t1
  spec, "downloads a plain design file that the import form reads".

**D7.5. When I sign in, I can move my work to a store of my own.**

- I sign in from a design in the shared store, and I come back to that design.
- I move the design to "My local designs", which only my account opens and which is encrypted.
  The shared store no longer has it, and I lose nothing.
- Tests: the t1 spec, "signs in from a shared design, then moves it to My local designs".

## 4. The operator: sizes a system that already runs

**Who they are.** A backend engineer or a site reliability engineer. They own a production system
and are on call for it. An event comes: a launch, a sale, a migration, or a cost review. They
must know the headroom of the system, and which change is the safest.

**What they bring.** Kubernetes manifests. OpenTelemetry traces. Dashboard figures: requests per
second, p50 and p99, error rate, and replica counts.

**What they use today.** Dashboards, for example Grafana, and a load test against a staging
environment, for example with k6. A load test gives a real number, but for the staging system and
for one test script. The board must answer the questions that a load test is too slow or too
expensive to answer.

**What they must leave with:**

- The headroom at the traffic of the event.
- The first thing that saturates, and at what traffic factor.
- The effect of the failure that they fear: a slow dependency, a retry storm, a lost replica, or a
  lost zone.
- The cheapest change that holds the event.
- A board that matches the dashboard at today's traffic.

**What makes them stop using the board.** At today's traffic the board does not match the
dashboard, and nothing says why. An import loses services or connections and does not say so.
The board becomes slow at the size of their system.

**Questions they ask.** "What breaks first at 3× on launch day?" "If the recommendation service
slows to 500 ms, what happens to checkout?" "Can we remove two replicas of the cart service?" "Do
our retries make a slow database worse?" "Does the board show last Tuesday's outage at the traffic
of last Tuesday?"

**The audit tests these journeys** on the OpenTelemetry demo.

### O1. The import: my system on the board, without drawing

Goal: the running system on the board, from its manifests and its traces, with nothing lost in
silence.

**O1.1. I import my Kubernetes manifests, and each workload becomes a node.**

- I give the manifests as files, or as one rendered file, for example the output of
  `helm template`.
- Each workload becomes a node of the matching kind. For example, a PostgreSQL `StatefulSet`
  becomes a SQL store, not a service.
- Each `Ingress` that sends requests to a workload becomes a load balancer between the client and
  that workload. It takes the figures of the component, and the design says that the import chose it.
- The replica count comes from the manifest. The range of an autoscaler comes from its
  `HorizontalPodAutoscaler`.

**O1.2. I import traces, and the requests between services become edges with measured figures.**

- Each request from one service to another becomes an edge, in the direction of the request.
- The spans give each node its measured rate, and its p50 and p99 of service time. Each figure
  says that it comes from a measurement (U2).
- The import tells a synchronous request from a message through a broker, for example Kafka.

**O1.3. I import the managed services from our infrastructure code.**

- The resources in our Terraform become nodes of the matching kind. For example, an RDS database
  becomes a SQL store, an SQS queue becomes a queue, and an ElastiCache cluster becomes a cache.
- A managed service is not in the Kubernetes manifests. With no drawing by hand, this import is
  its only way into the design.

**O1.4. The import tells me what it skipped, and why.**

- A list shows each object and each span that the import skipped, with the reason.
- A service that has no traffic in the traces still appears, and says that it has no measured
  traffic.
- Nothing disappears in silence.

**O1.5. The manifests, the traces and the infrastructure code become one design.**

- A service that appears in more than one of them becomes one node, not two.
- When they disagree, the board says so. For example, a service that is in the traces and not in
  the manifests.
- A dependency that appears only in the traces, for example a payment provider, becomes a
  dependency that my team does not run (D1.6).

**O1.6. I correct what the import got wrong, with the gestures that I use on a design I drew.**

- I change the kind of a node, its name, or an edge.
- The board treats the imported design as my design. No part of it is read-only.

### O2. Calibration: the board matches the dashboard at today's traffic

Goal: at today's traffic, the board gives the figures that production gives. Where it does not,
it says where and by how much.

**O2.1. I give the figures from my dashboard, and each one says that it comes from a
measurement.**

- For a node: the rate, the p50 and the p99 of its service time, the error rate, and the
  replicas.
- I say where and when I measured each figure. The board shows how old each measured figure is.
- With no click, the board shows how much of the answer now rests on measured figures (U2).

**O2.2. At today's traffic, the board and the dashboard agree, or the board says where they
differ.**

- For each output figure that I measured, for example the p99 at the frontend, the board shows
  its own figure next to mine.
- The board shows the difference between the two figures in percent.
- On measured inputs, the difference is less than 10%. `CLAUDE.md` makes that claim (ADR-006).

**O2.3. When the board and the dashboard disagree, the board helps me find the wrong input.**

- The board shows which nodes contribute most to the difference.
- The derivation of that figure shows which of its terms are still defaults (U2, U3).

### O3. Headroom: at a named event's traffic, per request type

Goal: the headroom for the event, for each request type, on my measured figures. D3.1 to D3.6
apply here with no change. The stories below say only what is different for the operator.

**O3.1. I give the traffic of the event for each request type, and the board says if the system
holds it.**

- Each request type has its own factor. For example, a sale is 4× on browse and 6× on checkout.
- For each request type, the board says if the system holds the event, and the headroom that is
  left.

**O3.2. I see which request type causes the first saturation.**

- The board names the first node to saturate, and the request type that brings most of its load.
- I see what happens to the other request types that pass through that node.

**O3.3. I select a service, and the inspector says what breaks if it stops, with no click.**

- The status block has a row "If it goes down". The row says what the other services lose when this
  one stops. It shows it without a click, so a figure on the screen is always the answer for the
  design on the screen.
- When other services break, the row says how many, and names the worst three with their errors.
- If nothing else breaks, the row says so in one line.
- A move or a new name does not ask again. A change to a figure or to the traffic does ask again,
  and the old rows go while the new answer is on its way.

**O3.4. I select a service, and the inspector says its headroom with no click, and says it again
after an edit.**

- The inspector has a Headroom row directly under the status. The row gives the headroom of the
  service.
- The row gives a reason only where the reason names a limit that the status note does not.
- After an edit that changes a figure, the old figure goes. The row shows the range that the
  finished solves prove, and then the new figure.
- When the header is compact, the factor follows the status figure.

### O4. The failure I fear: its effect, before it happens

Goal: the effect of one failure on each request type, and what limits that effect.

**O4.1. I make one dependency slower, and see what happens to each request that reaches it.**

- I set a new latency on one node. For example, 500 ms on the recommendation service.
- I see the effect on each request type that reaches it.
- I also see the effect on request types that share a service with it, and wait for the same
  threads.
- Timeouts and retries act as they do in production (D5.4).

**O4.2. I make one dependency fail a share of its requests, and see where the errors go.**

- I set an error rate on a node or on an edge.
- I see which request types fail, and which fallbacks serve them.
- If retries make a storm, the board shows the extra load on the failing node.

**O4.3. I remove a replica or a zone, and see if the system holds.**

- I remove one replica, and see the new headroom (D4.6).
- I remove a zone, and each node loses the replicas that it has in that zone (D3.7).
- Before I remove anything, the board says which nodes have all their replicas in one zone.

**O4.4. The board says what it cannot show about a failure.**

- For example, how long a queue backlog takes to drain after the consumers stop for 30 minutes.
- For example, a breaker that opens and closes again over time.
- The board says so at the place where it applies. It does not show a number that looks like an
  answer (U2).

### O5. The cheapest fix: the change that holds the event

Goal: the change that holds the event, at the lowest cost that I can find.

**O5.1. The board proposes the changes that hold the event, with the cost of each one.**

- For the first node that saturates, the board proposes more replicas, more capacity, or an
  autoscaler range.
- Each proposal shows the new headroom and the new cost.
- I compare two proposals as in D4.3.

**O5.2. I remove capacity where the headroom is large, and see that the system still holds.**

- The board shows which nodes have the most capacity that the traffic does not use.
- I remove two replicas from a node, and the board shows the new headroom and the saving.

### O6. The whole platform: every service on one board

Goal: the whole platform on one board, as fast to use as a small design (U5).

**O6.1. I open a design of 250 nodes, and it is as fast to use as a design of 10 nodes.**

- It opens, answers an edit, pans and zooms within the targets in the audit note.
- An arrange of all 250 nodes does not stop the board.

**O6.2. I find a service by its name, and the board takes me to it.**

- I type part of the name, and the board shows and selects the matching node.
- It works for a node that is outside the view.

**O6.3. I read the platform at each zoom level.**

- At a zoom that shows all 250 nodes, I still see which nodes saturate.
- When I zoom in, the figures appear, and I do not lose my place.

**O6.4. I focus on one part of the platform, and the rest stays out of my way.**

- The part is a group, a team, or the path of one request type.
- The rest of the board stays visible, but less prominent.

### O7. After the next deploy: the board stays true

Goal: after the system changes, a board that still describes it.

**O7.1. I import again after a deploy, and see what changed in the system.**

- New services, removed services and changed replicas appear as a list of changes (D4.4).

**O7.2. A new import keeps my measured figures and my corrections.**

- A figure that I measured does not change back to a default.
- When a new trace gives a new figure, I choose which figure to keep.
- A correction that I made in O1.6 stays.

### O8. The last incident: the board shows a past failure

Goal: the board shows an incident that happened, at the traffic when it happened. A past incident
is the strongest test of the board's numbers, because the operator already knows the answer.

**O8.1. I give the traffic and the cause of a past incident, and the board shows the same
failure.**

- I give the traffic at the time of the incident, and its cause. For example, a payment provider
  that became slow.
- The first node that saturates on the board is the node that saturated in production.
- The board fails at a traffic near the traffic at which production failed.

**O8.2. When the board does not show the incident, it helps me find why.**

- The board says which parts of the incident it cannot show. For example, a burst of traffic
  shorter than one minute.
- O2.3 applies: the board shows the inputs that contribute most to the difference.

**O8.3. I test the fix on the same board.**

- I apply the fix, and the board shows that the incident does not happen again at that traffic
  (D5.2).

## 5. The reviewer: approves a change to a design in git

**Who they are.** An engineer on the team, or on a team next to it. Their service is in the
design. The design is a file in the team's repository, and a teammate proposes a change to it in
a pull request.

**What they bring.** The pull request. Knowledge of their own service. The team's latency and
availability targets.

**What they use today.** The text diff of the design file in the pull request. The diff shows
which lines changed, but not what the change does to the numbers.

**What they must leave with:**

- What the change does to the structure of the design.
- What the change does to the numbers, and to their own service first.
- If the design still meets the team's targets.
- A review comment that has evidence in it.

**What makes them stop using the board.** The pull request shows a changed file and not a changed
result. They must copy the design to a scratch place to run it. The CI check fails with a message
that they cannot act on.

**Questions they ask.** "What does this pull request do to my service's p99?" "Does the design
still meet 99.9%?" "Two of us changed the design. Which version holds?"

**The audit tests these journeys** on the checkout design, in a repository.

### R1. Open: the team's design, from our repository

Goal: the team's design, opened from our repository, at the branch or the commit that I need.

**R1.1. I connect the board to our repository in one step, with the access that I already
have.**

- I connect my GitHub or GitLab account, and I see the repositories that my account can read.
- The board asks for no access that it does not use.
- The design goes to no server other than our Git provider. I can tell our security review so,
  and show why.

**R1.2. I find a design in the repository by its name or by its path.**

- A repository that holds many designs lists each one, with its path.

**R1.3. I open the design at any branch or any commit.**

- During my work, the board shows the branch and the commit.
- A link names the repository, the branch and the design. It opens the same design for each
  member of the team who can read the repository.

### R2. Review: what a change does, before it merges

Goal: what a proposed change does to the design and to the numbers. I see it in the pull request
itself, and the board is one click away.

**R2.1. In the pull request, I see what the change does to the numbers, with no board open.**

- A check or a comment on the pull request shows a table of the main figures, before and after,
  for each request type.
- The table shows each node that the change moves, with the team that owns it.
- The table says if the change breaks a target (R5).

**R2.2. From the pull request, one click opens the board at the branch, with the change
marked.**

- The board shows which nodes and edges the change added, removed or changed.
- I change between the base and the branch, and see the numbers change.

**R2.3. I see what the change does to my own service first.**

- I choose my service, and the board shows its load, its p99 and its headroom, before and after.
- When the change is far from my service, the board shows the path from the change to it.

**R2.4. I put the evidence in my review comment.**

- I copy a figure or a table from the board into the comment (D6.1).
- The link in my comment opens the version that I reviewed (D6.2).

### R3. Propose: my own change, from the board

Goal: my own change, sent from the board as a pull request, with a description that a reviewer can
use.

**R3.1. I edit the design on a branch, and my work is safe before I send it.**

- My edits stay after I close the tab, when the board says that they are in this browser. An
  edit that is less than half a second old when the tab closes can be lost.
- The board says where my work is: in this browser only, or at the remote too.

**R3.2. I send my change as a pull request from the board.**

- One action commits the change, pushes it, and opens the pull request.
- The board uses the word of my Git provider: a pull request on GitHub, a merge request on
  GitLab.

### R4. Two changes: settled by running both

Goal: when two changes meet in one design, I choose between them on their numbers.

**R4.1. When my change and a teammate's change conflict, I see both versions as designs that
run.**

- I see the numbers of each version, side by side (D4.3).
- I see which parts of the design are in conflict.

**R4.2. I choose a version, or combine the two, and the result runs before I commit it.**

- For each part in conflict, I take one side.
- The combined design solves before I commit it (U1).

**R4.3. A change to the layout alone never makes a conflict.**

- When two versions differ only in where the cards sit, the board merges them and does not ask
  me.

### R5. CI gate: a change that breaks our targets fails

Goal: a check in CI that rejects a change that breaks our targets, with a message that I can act
on.

**R5.1. I write our targets one time, in the repository, next to the design.**

- A target is a p99 for a request type, an availability, or a headroom at a named traffic
  (D3.6).
- The targets are a file, and the team reviews it like code.

**R5.2. CI runs the check on each pull request, and the check fails when a target breaks.**

- The check runs with no account and no network.
- For the same design, the check gives the same result as the board.

**R5.3. A failed check says which target broke, by how much, and why.**

- The message names the target, the figure, the limit, and the node that sets the figure.
- The message says how to see the same failure on the board.

**R5.4. I accept a known risk in the repository, and the check no longer fails on it.**

- The acceptance has a reason, and each reviewer sees it (D5.3).
- An acceptance that has a mistake in its name fails the check. The check does not ignore it.

### R6. Owners and history: each part's owner, and past runs

Goal: who owns each part of the design, and how a past version compares with today.

**R6.1. I name the team that owns each node, and I show only one team's nodes.**

- The owner is part of the design, so each reviewer sees it.
- The board shows one team's nodes and the edges into them (O6.4).

**R6.2. I open a past version, run it, and compare it with today.**

- The past version solves as it does today (U1).
- I compare it with today's version, as in D4.3.

## 6. Where today's app differs

The product audit filled this section on 2026-09-14 (`docs/evidence/scope-product-audit.md`). Each
story gets one row: its result (holds, partial or fails), the observations behind it,
and its candidate phase from the triage. A dash means that no observation or phase applies.
"Declined" in the phase column means that a decision already covers the story, and the review
does not change it. "Known limit" points to a limit that `MODEL.md` already lists. "Not scheduled" means that no
decision of the review covers the story yet. When a phase lands, its rows change to the result
that the phase's browser check saw.

A row that waits on more than one phase says which of them landed, for example "54 landed, 59".

A table cannot say why a row is `partial`. These rows have a reason that is not an observation:

- **D3.7.** No setting puts a node in a zone or a region. A group tag can mark a zone, and
  `networkMs` of an edge prices one hop.
- **O1.1.** The import does not read a `HorizontalPodAutoscaler`, so the range of an autoscaler is
  not in the design.
- **O1.4.** A service that has no span in the traces has no node.
- **D5.3.** The design keeps which rule is ignored and where, and `kzkt diff` says a change of it.
  It keeps no reason.

### The decision maker (§3)

| Story | Result  | Observations                      | Candidate phase                                           |
| ----- | ------- | --------------------------------- | --------------------------------------------------------- |
| D1.1  | partial | A18, A44, A76, A80                | 59 landed, the fresh pass decides                         |
| D1.2  | holds   | A30, A32                          | 59 landed                                                 |
| D1.3  | holds   | A41                               | 59, landed                                                |
| D1.4  | holds   | A13, A31, A69, A71, A74, A75, A77 | 54 landed, 56 step 5 landed, 59 landed                    |
| D1.5  | partial | A9, A21, A33                      | 56, 59 landed                                             |
| D1.6  | holds   | A1                                | 56 step 4 landed, 66 landed                               |
| D2.1  | holds   | A23, A71                          | 54 landed, 59 landed                                      |
| D2.2  | holds   | A23, A29, A70, A71                | 54 landed, 59 landed                                      |
| D2.3  | holds   | A25                               | 54, landed                                                |
| D2.4  | partial | —                                 | known limit                                               |
| D2.5  | fails   | —                                 | known limit                                               |
| D3.1  | holds   | A26, A73, A78                     | 54 landed, 59 landed                                      |
| D3.2  | partial | A3, A5, A8, A12, A40, A72, A79    | 54 landed, 56 steps 2 and 3 landed, 56 second pass, later |
| D3.3  | holds   | A17, A28, A40                     | 54, landed                                                |
| D3.4  | holds   | A29                               | 59 landed                                                 |
| D3.5  | partial | A1, A2, A15, A36                  | 56 steps 2 and 4 landed, 59 landed, later                 |
| D3.6  | fails   | A45                               | 58                                                        |
| D3.7  | partial | A11, A19                          | 54 landed, not scheduled                                  |
| D4.1  | partial | A37                               | 58                                                        |
| D4.2  | partial | A37                               | 58                                                        |
| D4.3  | fails   | A37                               | 58                                                        |
| D4.4  | partial | —                                 | 58                                                        |
| D4.5  | fails   | A27                               | 58                                                        |
| D4.6  | partial | A10, A20, A43                     | 54 landed, 56, 60                                         |
| D4.7  | fails   | A49                               | parked until 58                                           |
| D5.1  | partial | A4, A10, A11, A34, A42            | 54 landed, 56 step 3 landed, 56 second pass               |
| D5.2  | holds   | —                                 | —                                                         |
| D5.3  | partial | A46                               | 58                                                        |
| D5.4  | partial | A13, A42                          | 54 landed, 56 step 5 landed, not scheduled                |
| D6.1  | fails   | A47                               | 58                                                        |
| D6.2  | partial | A48                               | 58                                                        |
| D6.3  | partial | A47                               | 58                                                        |
| D7.1  | holds   | —                                 | 70, 72 landed                                             |
| D7.2  | holds   | —                                 | 70, 72 landed                                             |
| D7.3  | holds   | —                                 | 71, 72 landed                                             |
| D7.4  | holds   | —                                 | 71, 72 landed                                             |
| D7.5  | holds   | —                                 | 72 landed                                                 |

### The operator (§4)

| Story | Result  | Observations       | Candidate phase                        |
| ----- | ------- | ------------------ | -------------------------------------- |
| O1.1  | partial | A50, A53           | 57 landed, not scheduled               |
| O1.2  | holds   | A56, A57           | 57, landed                             |
| O1.3  | fails   | —                  | not scheduled                          |
| O1.4  | partial | A51                | 57 landed, not scheduled               |
| O1.5  | fails   | —                  | not scheduled                          |
| O1.6  | holds   | A54, A60, A61      | 57, landed                             |
| O2.1  | partial | A1                 | 56 step 4 landed, 67                   |
| O2.2  | partial | A56, A59           | 57, 57.5 landed, not scheduled         |
| O2.3  | partial | —                  | 57 landed, not scheduled               |
| O3.1  | fails   | —                  | not scheduled                          |
| O3.2  | holds   | A29                | 59 landed                              |
| O3.3  | holds   | —                  | ADR-052                                |
| O3.4  | holds   | —                  | ADR-052                                |
| O4.1  | partial | —                  | not scheduled                          |
| O4.2  | partial | A1, A13            | 56 steps 4 and 5 landed, not scheduled |
| O4.3  | partial | —                  | not scheduled                          |
| O4.4  | partial | A3                 | 56 step 2 landed, not scheduled        |
| O5.1  | partial | —                  | not scheduled                          |
| O5.2  | fails   | —                  | not scheduled                          |
| O6.1  | fails   | A82, A83, A85, A86 | 55                                     |
| O6.2  | fails   | —                  | not scheduled                          |
| O6.3  | partial | A55                | 55                                     |
| O6.4  | fails   | —                  | not scheduled                          |
| O7.1  | fails   | —                  | after 57                               |
| O7.2  | fails   | —                  | after 57                               |
| O8.1  | partial | A62                | 56 step 4 landed                       |
| O8.2  | fails   | A62                | 56 step 4 landed, not scheduled        |
| O8.3  | holds   | —                  | —                                      |

### The reviewer (§5)

| Story | Result  | Observations | Candidate phase                                                                  |
| ----- | ------- | ------------ | -------------------------------------------------------------------------------- |
| R1.1  | partial | A64          | declined                                                                         |
| R1.2  | partial | —            | not scheduled                                                                    |
| R1.3  | partial | A48          | 58                                                                               |
| R2.1  | partial | A45          | 58                                                                               |
| R2.2  | fails   | —            | 58                                                                               |
| R2.3  | fails   | —            | 58                                                                               |
| R2.4  | fails   | A47, A48     | 58                                                                               |
| R3.1  | holds   | —            | —                                                                                |
| R3.2  | partial | A68          | 58                                                                               |
| R4.1  | partial | —            | 58                                                                               |
| R4.2  | holds   | A65          | 53, landed                                                                       |
| R4.3  | holds   | —            | 53, landed                                                                       |
| R5.1  | fails   | A45          | 58                                                                               |
| R5.2  | partial | A45, A63     | 58. For A63, `designs-template/` holds the gate, and it needs the v0.3.0 release |
| R5.3  | partial | —            | 58                                                                               |
| R5.4  | partial | A46          | 58                                                                               |
| R6.1  | fails   | —            | not scheduled                                                                    |
| R6.2  | partial | A48          | 58                                                                               |

## 7. What these stories do not say

- **How the UI does it.** A story says what a user can do. The audit decides if the app does it,
  not how the app must do it.
- **What a number must be.** A story asks for a number and for its reason. `MODEL.md` decides the
  number.
- **What to teach.** No story is for a user who learns system design (ADR-007).
- **Where a card sits.** The section Placement of `UI.md` holds the layout.
