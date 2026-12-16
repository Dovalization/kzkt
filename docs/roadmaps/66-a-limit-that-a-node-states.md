# Phase 66 — a limit that a node states

**Status:** closed 2026-12-13. It started on the same day. The product owner took the six
decisions below on that day, and took each recommendation.

**Goal:** a node can state a rate limit, for all traffic or for each request class. It admits
requests up to the limit, refuses the others at once, and adds no wait. An API gateway, a load
balancer, a sidecar and a new node for a third-party API take the setting.

## Why now

A node at its rate is not a rate limit. It holds a queue, and each request waits in it. A real
rate limit refuses the excess at once with a 429. So a design that stands for a provider with a
documented limit reads worse than the real system (`JOURNEYS.md` D1.6, product audit A1).

A case study found the cost. A shop on Black Friday calls a payment provider with a limit of
100 requests per second. The board used an App Server for the provider. Above the limit, the queue
of that App Server filled, and checkout showed a median of 15 s. The real provider refuses the
excess in milliseconds.

The phase was to start after the number pass of Phase 56, because it uses the law of that phase
for a node that refuses.

That law is on `main` (`MODEL.md` §1.7). Its caller half is not:
`MODEL.md` §8 item 26 is fixed only for a call with one attempt. A scope on 2026-12-13 measured
that the open half does not stop this phase. A rate limit adds no wait, so it does not start the
storm of item 33. The error that stays is in the safe direction. So the phase comes before
Phase 68, and `MODEL.md` §8 states the error.

## What exists

- Admission is one share for each request class. `getThroughputShare` in `design-index.ts` admits
  `effectiveRps × shedAbove`, and it refuses the excess in proportion across the classes.
- A queue fills at capacity. `walkNode` in `walk.ts` sets `isFull` when the charged load reaches
  `effectiveRps`. The latency then stops at `service + drain` (`MODEL.md` §2.4).
- `design/fix.ts` replays the admission when it proposes a fix.
- No component stands for a third-party API.
- The event simulation has slots and a limit on its queue. It measures a concurrency limit with no
  queue. It has no gate on the rate.
- A node has no field that holds a value for each request class. An edge has three: `fanout`,
  `timeoutMs` and `retry` (`FORMAT.md` §5.8). A param holds a number, a string or a boolean, and
  not a mapping.

## Decisions

**Decided on 2026-12-13.** The product owner took each recommendation.

| Decision                  | Taken                                                                                                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The field                 | `rateLimitRps`, a node field in the shape of §5.8: the bare value, or `byRequestClass` with an optional `default`. The limit is for the node, not for each replica                                     |
| The version of the format | No version step before the release. The field extends `kzkt/design@1` in place. Version steps start after the release                                                                                  |
| The status                | A new status, `limited`, with the legend word "Rate limited". A limit has its own cause and its own repair                                                                                             |
| The new component         | `external-api`, "Third-party API", archetype `service`. It has no rate limit until the design states one, no queue and one replica                                                                     |
| The rules                 | `scale.fixed-fleet-saturated` does not fire on a node at its stated limit, or on a third-party API. A new rule, `retry.into-rate-limit`, fires on a retried call into a node that refuses at its limit |
| The event simulation      | A token bucket with a depth of one second of its rate. Two rows: `rate-limit` with one attempt, and `rate-limit-retried` with two                                                                      |
| The error that stays      | A bullet in `MODEL.md` §8 item 26: a retried call into a rate limit                                                                                                                                    |

## What an older build does with the field

The field is in place, so a build from before this phase reads a file that holds it. A scope measured
this on 2026-12-13, with `main` at `16b7a291`:

| The file holds                      | The parse                        | A save by that build | `kzkt check`                                             |
| ----------------------------------- | -------------------------------- | -------------------- | -------------------------------------------------------- |
| `rateLimitRps` on a node, per class | Removes the key, with no warning | Removes the key      | Exits with 0, and does not name the key                  |
| `rateLimitRps` on a node, bare      | Removes the key, with no warning | Removes the key      | Exits with 0, and does not name the key                  |
| `rateLimitRps` as a param           | Keeps the key                    | Keeps the key        | Names the key, does not check the file, and exits with 0 |

So an older build reads a node with a stated limit as a node with no limit. The product owner
accepted this for the time before the release. The app and the CLI ship from one commit, and the
package is not on npm. `FORMAT.md` §5.3 states it beside the row.

## Steps

1. This record.
2. The event simulation, before the solver: a token bucket, and the two rows with the errors of
   today.
3. The format and the document: the field, its Command, its diff and its source mark. The solver
   does not read it yet.
4. The solver: admission at a stated limit, with no full queue and no drain. No figure moves where
   a design states no limit.
5. The registry: the third-party API, and the components that take a rate limit.
6. The inspector and the board: the field, the card, the meter, the headroom and the legend.
7. The rules.
8. The documents, after the sign-off of the two rows.
9. A look at the running app.

## Done when

- A node of the four kinds states a rate limit, for all traffic or for each request class.
- The node refuses above its limit at once, adds no wait, and says so on its card and in the
  headroom.
- No figure moves where a design states no limit. The parity test, the one-edit sweep and the solves of
  the starters prove it.
- The two rows of `MODEL.md` §9.2 have the sign-off of the product owner.
- `MODEL.md` §8 item 26 states the error that stays.

## What the build found

**Two more decisions, on 2026-12-13.** The product owner took both.

- **The meter stays the gauge of the capacity.** It shows how full the fleet is, and the card
  gets two rows for the limit: "Limit" and "Refused". A third-party API has no capacity, so its
  meter stays empty.
- **The team cannot change the replicas of some components.** `fixedReplicas` on a component removes the replica
  stepper on the card and the autoscaling in the inspector. A client and a third-party API set
  it. It extends the schema of a component in place, with no version step.

**The message of the new rule has no figures.** The approved message quoted the attempts and
the share refused. A rule message is a fixed text, and the rule language has no figures in it.
The product owner chose the fixed text, and the figures stay on the edge and on the card.

**The inspector counted each refusal two times.** Its row "Shed" read 43% on the provider
beside "43% refused". The row now shows only what the fleet dropped of what it let in.

**The event simulation gave the board no limit.** `toNode` did not copy `rateLimitRps` to the
design that the board solves, so the first measure of a row compared a limit with no limit. The
fix lands with the rows.

**The two rows, signed off on 2026-12-13.** Each figure is the board less the event
simulation, at the entry, and five seeds agree within the tolerance of the table.

| Row                  | Answered | Errors |  p50 |  p99 |
| -------------------- | -------: | -----: | ---: | ---: |
| `rate-limit`         |       0% |  +0.13 |  −7% | +30% |
| `rate-limit-retried` |       0% |  +0.06 | +15% | +54% |

The limit adds no error of its own. With no limit, the same design gives −7% and +32%. That is
the error of a chain that adds its quantiles.

The retried row adds 22 points to the p50. The board charges each refused attempt at the wait of
the target. On the Black Friday design at 8.25×, the p50 of checkout is 619 ms with the retry. It
is 432 ms with one attempt, and the errors are 18.7% in both cases.

**One name had two values.** `admittedRps` was the rate that a node takes in, its capacity times
its shed threshold. The solver step gave the same name to the rate that a rate limit lets in. The
product owner chose the standard term of a token bucket for the second value: the conforming
rate, `conformingRps`. The admitted rate keeps its name and its meaning.
