# Changes to kzkt

What each version changes, for a team that gates on `kzkt check`. A version that changes what a
rule fires on says so here, because a build can go red with no change to the design.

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
