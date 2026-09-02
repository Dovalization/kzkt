# The model, read against the literature — 2026-09-02

_Two rounds. Round one is the fifteen-question assessment; round two is the verification pass
answering §3's eight challenges, and it withdrew a citation, relabelled another and reversed the
headline recommendation. Read §6 before acting on §5._

The first outside research this project has commissioned on the solver. A dossier was written
from `docs/MODEL.md`, the audit and the queueing note — the product constraints, the maths with
formulas, the declared limitations, the known defects, and the in-house measurements — and put to
a research agent with fifteen ranked questions. The report is
`compass_artifact_wf-36a92f12…_text_markdown.md`, kept beside this note.

**The headline is that nothing in §5 of the dossier was contradicted.** Every in-house
measurement the agent was asked to attack came back corroborated: the variability term, the
many-server narrowing against single-server widening, burstiness as second-order, discrete-`k`
mixing beating whole-sum moment-matching, per-call fan-out, and firing the drain plateau at
capacity. The citations are largely real and correctly attributed.

**The structural finding is smaller and more useful: the report mostly reprioritises a queue that
already exists.** Ten of its fifteen questions produced either pure corroboration or a
restatement of something already sitting in `scope-simulation-audit.md` §5 waiting for sign-off.
Five are new, and two of those are buildable now. That is worth saying plainly, because a
39-page report reads like a work programme and this one is largely a second opinion on a work
programme we already had.

**And the most useful sentence in it is the last caveat**, not the recommendations: no
authoritative source gives a numeric error envelope for this specific combination — two-moment
waiting-time distribution, ρ to 0.99, `c` to 200, log-normal service. The literature can say what
shape the right answer has and cannot say how wrong we are. So `tests/queueing-closed-form.test.ts`
is not a stopgap until better sources turn up; it is the only instrument that can answer a
KZKT-specific accuracy question, and it should be treated as an asset rather than as scaffolding.

---

## 1. What maps onto the existing queue

Read against `scope-simulation-audit.md` §5. No new work in this table — it changes priorities,
not scope.

| Report                                                 | Audit §5                                              | What the report adds                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------ | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q2 — tail quantiles from a mean-wait ratio             | **item 10**, quantile-of-sum, measured and not landed | Published names for both regimes (Kingman heavy traffic at `c = 1`; QED/Halfin–Whitt at wide `c`), a named closed-form object to read from (Whitt 1993 §3.2's atom-at-0 plus exponential conditional wait), and **an argument against our decline**: move it together with the `Cs²` floor rather than alone. **Round two withdrew the named object — §6b** |
| Q14, first half — degenerate `exceedance`              | **item 4**                                            | Reclassifies it as **unsafe-direction**, which we had not done                                                                                                                                                                                                                                                                                              |
| Q3 — median-for-mean in the derived `c`                | **item 11**                                           | Confirms the mean is the correct input; USL assessed and rejected as a default-registry mechanism                                                                                                                                                                                                                                                           |
| Q8, defect 3 — skewed drain is fleet-sized             | **item 7**                                            | Nothing new                                                                                                                                                                                                                                                                                                                                                 |
| Q9 — the reach gate step                               | **item 16**                                           | Names the exact alternative (invert the mixture CDF numerically) and confirms the step is defensible                                                                                                                                                                                                                                                        |
| Q1, Q7, Q10 — Allen–Cunneen, Fenton–Wilkinson, M/M/1/K | —                                                     | Corroboration only. Q7 is the strongest: the literature independently predicts the multimodality finding that discrete-`k` mixing was built to fix                                                                                                                                                                                                          |
| Q5 — per-replica vs pooled                             | —                                                     | Closes an open statement. Power-of-d results say a balanced fleet is near the pooled ideal, so per-replica **overstates** congestion — the safe direction, and the default stands                                                                                                                                                                           |
| Q4 — the retry fixed point                             | —                                                     | Corroborates the framing, plus **Tarski**, below                                                                                                                                                                                                                                                                                                            |

## 2. What is genuinely new

### 2a. Tarski — free, and it narrows a stated gap

`MODEL.md` §4 currently says autoscaling's `ceil` makes `effectiveRps` a step function, that
"negative feedback with a discontinuity does not guarantee a fixed point exists", and that fifteen
hundred solves settling is a suspected gap rather than a reproduced one.

Tarski's fixed-point theorem: a monotone map on a complete lattice has a **least fixed point**,
and `ceil` of a monotone function is still monotone. So **existence is guaranteed** and only
**uniqueness** is open — oscillation between adjacent `ceil` steps stays theoretically possible.
Kleene iteration from the minimum state, which is what `graph.ts` already does, is exactly the
construction Tarski licenses.

Cost: one paragraph and a citation. Moves no number. **Do it first.**

### 2b. Defect 1 is a second unsafe-direction number

`MODEL.md` §7 names the p50 understatement as "the first number in the model known to err in the
unsafe direction." The zero-width `exceedance` is a second one and we recorded the figures without
classifying the direction: a service that always takes 10ms is reported timing out 2.5% at
T = 8ms where the truth is 100%, which reports a node **healthier than it is** and feeds the
retry loop through `edgeTimeoutRate`.

Blast radius, measured: `exceedance` is `lognormal.ts:214` with exactly two callers —
`edge.ts:368` (`edgeTimeoutRate`) and `fix.ts:464` (a resolver's threshold check). Reached by
`compute.realtime`, whose pair is `900000/900000`, and by any target the full-queue branch
collapses.

Cost: a line in §7, a line in §8, and a row in the audit. Moves no number on its own. The **fix**
is audit item 4 and does move numbers.

### 2c. Q12 — deriving the breaker's open fraction. The most interesting item, and the report undersells it

Breaker state was asked and declined twice, at the Phase 3 and Phase 5 gates, on the grounds that
"is it open" is a question about a moment and a clockless steady state cannot answer it. We already
conceded at Phase 5 that a _fraction_ is a steady state, which is why `circuitBreaker.openFraction`
exists as an asserted field. The report's contribution is that the fraction could be **derived**.

**The report's version does not work as stated.** It proposes a 3-state CTMC — closed / open /
half-open — solved for its stationary distribution, "a 3×3 linear system, trivial cost." But the
closed→open transition needs a _rate_, and with a deterministic steady-state failure rate `f`
against a configured `errorThreshold` there is no rate: either `f > errorThreshold` and the breaker
trips immediately and stays tripping, or `f < errorThreshold` and it never trips. A step function,
not a transition rate. This is the original objection reappearing one level down.

**The version that does work is more interesting and bigger.** An intermediate open fraction exists
only because the _observed_ error rate over the breaker's evaluation window is noisy around the
true one. With `n = λ × window` requests and true failure rate `f`, the observed rate is
`Binomial(n, f) / n`, and `P(trip per window) = P(observed > errorThreshold)` — a closed-form
binomial/normal tail. The open fraction then follows by renewal-reward over
`(time to trip) + openMs + (probe)`.

That is genuinely closed form, needs no clock, and predicts something true that the model cannot
express today: **a low-traffic breaker flaps and a high-traffic one is decisive**, because the
transition width is set by `√(f(1−f)/n)` and therefore by the traffic rate. It would make a breaker
respond to the traffic slider, which is the product's whole gesture.

Three costs, none of them fatal and none of them "trivial":

1. **It needs a field the schema does not have.** `design.ts:187` declares `errorThreshold`,
   `openMs` and `halfOpenProbes`. There is no evaluation window, and without one the binomial `n`
   is undefined. That is a file-format change.
2. **It puts sharp negative feedback inside the fixed point.** Open fraction ↔ failure rate ↔ load,
   with a transition that is nearly a step at high `n`. This is precisely the shape §2a says Tarski
   gives existence for and not uniqueness.
3. **It reverses two recorded declines**, so it needs writing up as a reversal rather than landed
   quietly — `ROADMAP.md`'s "Reopened once, on the record" is the convention.

Consumers if it lands: `breakerOpenFraction` (`edge.ts:207`), read by `walk.ts:428`,
`edge.ts:797` and `edgeContribution`. The asserted field would stay as an override.

### 2d. Q13 — backoff, and a correction to the report's reasoning

Retried waits are pure sums of attempt durations; backoff carries no delay, and `toModelLimits`
declares it. The report offers a closed-form correction: under capped exponential backoff with full
jitter, expected added delay before attempt `k` is `Σ min(b·2^{i-1}, M) / 2`, mixed over the
attempt-count distribution `retry-wait.ts` already computes.

The formula is right and cheap. **The report's safety analysis is wrong for this model.** It claims
omitting backoff's load-reduction effect "overstates load (safe)" and partly offsets the latency
understatement. There is no such offset here: our retries have **no time dimension**, so a request
making three attempts contributes three attempts to the steady-state offered rate whether or not
they are spaced. Backoff changes _when_, not _how many_, and this model has no _when_. What it
would reduce is peak load in a transient, and the model has no transients.

So the only real effect is the latency understatement — and that one is not free either, because a
longer retried wait crosses the caller's timeout more often, which changes failure, which changes
retries. It sits inside the fixed point rather than beside it. A solver number move on every
retried path, needing sign-off, not an additive term bolted on afterwards.

### 2e. Q14 — the timeout-conditioned attempt, which is not the same item as 2b

`retry-wait.ts` already declares this and names it as not fixed: attempts are iid, drawn from one
distribution, where in truth a timing-out attempt takes exactly `T` and a successful one is drawn
from the service distribution truncated to `[0, T]`. The correct per-attempt law is
`P(timeout)·δ_T + (1 − P(timeout))·(X | X ≤ T)`, and the moments are closed form using the `Φ` and
the truncation `attemptMoments` already computes.

The report bundles this with 2b under one unsafe heading. They are separate: 2b is a degenerate-input
defect in the `exceedance` reader; this is a modelling refinement in the attempt law. Fixing either
leaves the other. The file's own docstring already names the blocker — correcting it needs failure
decomposed into timeout and downstream-error halves, and `edgeFailureRate` combines them before
`retriedWaitMs` ever sees them. That decomposition is the actual work, and the report does not cost it.

### 2f. Q8 — a testable hypothesis about skew, and a question about what it would prove

`hottestShardShare = 1/n + keySkew × (1 − 1/n)` is characterised as "a reasonable ad-hoc
interpolation, not a standard named parameterization", against Zipf exponents and balls-into-bins
maximum-load as the established alternatives. The hypothesis worth testing: linear interpolation
may **understate** hottest-shard load relative to a Zipf tail, which would be the unsafe direction
and would bear on defect 2 (`skewPenalty` not the ratio it promises under write traffic), whose
direction is currently unrecorded.

**What is not obvious is what a mismatch would prove.** `keySkew` is user-supplied, not fitted —
`scope-sharding.md` §6 already concluded the parameterisation is right and the label is wrong. If a
user types 0.6, the question is what they meant, not whether 0.6 maps to a Zipf exponent. A Zipf `s`
would be a different knob with the same problem unless something fits it from data. The genuinely
useful half is the balls-into-bins observation that overload arrives **earlier than the mean
predicts** — that is about the shape of the onset, not about the knob, and it is checkable in the
testbed.

### 2g. Q11 and Q6 — prior art to read, not work to schedule

**LQNS / LINE** is named as the closest published system to this one: software servers calling
lower-tier servers, solved by MVA plus fixed-point layer decomposition, with published accuracy
limits and a simulator fallback. That is a rigorous version of "walk the graph", and it is worth
reading before the next architecture change. The report's own verdict is right and worth keeping —
do **not** replace the open fixed point with closed-network MVA, which cannot represent retries and
needs inputs the registry does not have.

**A two-moment phase-type service surrogate** (Osogami–Harchol-Balter) is the upgrade that would
make the Q2 tail results exact rather than approximate, because phase-type has a finite MGF and
log-normal does not. Study, not schedule — it changes the distribution every reader is fitted to.

---

## 3. Where the report is pushed back on

Recorded here because the pushbacks are the input to a second round, and because a report kept
without its objections becomes a decision by default.

1. **The `Cs²` floor is not a free parameter.** Q2's recommendation is to move the quantile reader
   and the floor together, treating the floor as a coefficient in a joint fit. It is not a
   coefficient — it is the rule that an **unmeasured** `(p50, p99)` pair may not claim a tighter
   tail than exponential, because a model may always be told it is in more trouble. Loosening it is
   a decision about what a `rule_of_thumb` number is allowed to assert, and that half is a product
   question wearing a maths question's clothes.
2. **The MGF caveat undercuts the recommendation it is attached to.** Log-normal has no finite MGF,
   so the exponential-tail results are engineering approximations here rather than theorems — the
   report says so itself. That moves Q2 from "idiosyncratic versus standard" to "worse-motivated
   approximation versus better-motivated one", which is a real argument but a weaker one, and it is
   close to the ground our own decline already stood on.
3. **Q12's 3×3 CTMC does not produce a fraction from a deterministic failure rate.** §2c above.
4. **Q13's claimed safe-direction offset does not exist in a model with no time dimension.** §2d.
5. **Q14 conflates a degenerate-input defect with a modelling refinement.** §2e.
6. **Q5's internal arithmetic is muddled.** It says the per-replica pessimism "partly offsets the
   skew-drain overstatement" and in the same sentence that the two "point opposite ways". They do
   not: per-replica-versus-pooled overstates congestion, and the fleet-sized skewed drain overstates
   latency. Both overstate. They compound.
7. **"No published result contradicts §5" is corroboration of the sign, not of the size.** Given the
   report's own sourcing caveat, almost every corroboration is directional — theory predicting which
   way an error goes — rather than quantitative. Worth having stated explicitly per finding.
8. **Three citations to verify before either enters a document**, because they are the shape a model
   invents: the Whitt 1993 delay-probability erratum (`α(β/z)` for `α(β/√z)`, said to be corrected
   in Whitt 2004); the QED conditional-wait exponent `θ* = 2β/(Ca² + Cs²)`; and Reed 2009's
   O(1/√n) wait scaling.

---

**All eight went back, and §6 is what came of them.** Six landed, one was answered better than it
was asked, and one citation in three survived.

---

## 4. Blast radii, measured rather than estimated

For anything above that touches the solver.

| Change                           | Function                                | Call sites                                           |
| -------------------------------- | --------------------------------------- | ---------------------------------------------------- |
| The quantile reader (Q2)         | `nodeLatencyMs`, `node.ts:621`          | 4 — `walk.ts:290,291`; `fix.ts:461,462`              |
| The congestion factor feeding it | `nodeCongestion`, `node.ts:675`         | 2 — `walk.ts:229`; `fix.ts:454`                      |
| The `Cs²` floor                  | `serviceTimeVariability`, `node.ts:758` | 1 — `node.ts:683`                                    |
| Degenerate exceedance (2b)       | `exceedance`, `lognormal.ts:214`        | 2 — `edge.ts:368`; `fix.ts:464`                      |
| The breaker fraction (2c)        | `breakerOpenFraction`, `edge.ts:207`    | 3 — `walk.ts:428`; `edge.ts:797`; `edgeContribution` |
| The drain (defect 3)             | computed inline                         | 2 — `walk.ts:250`; `fix.ts:459`                      |

**`fix.ts` is on every row, and that is the thing to notice.** The rule-fix resolver replays the
solver's own arithmetic to search for a replica count that clears a finding, so any change to how a
quantile is read has to land in both places in the same commit. `node.ts:600` already records what
happens otherwise: a resolver that disagrees with the solver searches for a number that does not
clear the finding it was asked to clear, and `scope-sharding.md` §8 found exactly that between two
copies of the capacity formula, where every fixture happened to sit where the two agreed.

**A second consequence of Q2 that nothing above prices.** Congestion is currently one scalar per
node, and the inspector draws a `Derivation` — equation, named terms, contributing edges. Replace
the multiplicative reader with a distributional one and the equation on the card changes shape, not
just value. That is UI work and a copy decision, inside a phase whose whole justification is a
number nobody can see.

---

## 5. Sequence

**Free now — documentation, no solver number moves, no sign-off.**

1. Tarski into `MODEL.md` §4; the suspected gap becomes existence-guaranteed, uniqueness-open.
2. Defect 1 reclassified unsafe-direction in `MODEL.md` §7/§8 and the audit.
3. Q5 closes: per-replica confirmed conservative, with citations. Retires §2.2's "nowhere stated
   before this document".
4. The Fenton–Wilkinson multimodality citation into `retry-wait.ts`'s reasoning — the literature
   independently predicts what the discrete-`k` mixing was built to fix.
5. The "our testbed is the only instrument" conclusion written where it will be read.

**Then one decision, scoped before it is built.**

6. **Q2 as a pair** — the quantile reader and the `Cs²` floor. Round one is right that they only
   move together; the floor half is a product decision and needs to be argued as one. Success is
   measurable against the existing testbed: the p50 error crosses from −2…−8% to within ±2% without
   the p99 leaving its current band. Audit item 10, now with a reason to reopen it.

   **Round two moved this item rather than confirming it — see §6b.** The atom-plus-exponential
   reader it named is disqualified for log-normal service, not merely caveated, because the
   exponential tail asymptote needs a finite MGF and log-normal has none. The subexponential
   Pakes–Veraverbeke asymptotic is the correct family, and it carries a published warning that it is
   inaccurate at exactly the quantiles we read. **Nothing in the literature covers our σ range.** So
   this item is now: re-derive the target before building anything, and expect the testbed rather
   than a citation to settle it.

**Then the new capability.**

7. **Q12**, on the binomial-window formulation rather than the report's, with the schema field it
   needs, written up as a reversal of two recorded declines.

**Then the cheap corrections, each its own sign-off.**

8. Q13 backoff, inside the fixed point rather than beside it.
9. Q14's attempt law, once failure is decomposed into timeout and downstream halves.
10. Q8's onset-shape check in the testbed, which is the half of the skew finding that is about the
    model rather than about the knob.

**Reading, unscheduled.** LQNS/LINE before the next architecture change; phase-type surrogates if
Q2 lands and the approximation still bites.

---

## 6. Round two — the verification pass, 2026-09-02

The eight challenges in §3 went back to the agent. What came back is a citation-verification
report, kept beside this note. It is a better document than round one, and it changes the plan
rather than confirming it.

### 6a. The three flagged citations: one withdrawn, one relabelled, one real

| Claim                                                             | Verdict                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reed (2009) shows the wait is O(1/√n) in the QED regime           | **Withdrawn.** Reed proves a fluid limit and a process-level diffusion limit for the queue LENGTH. Steady-state waiting time is not treated — the citing literature says so outright: _"steady-state measures were not considered, since no closed form expressions are known to exist."_ Re-cite to **Halfin & Whitt (1981), Prop. 2.1** for M/M/n, and **Gamarnik & Goldberg (2013)**, _Ann. Appl. Probab._ 23(6):2382–2419, for steady-state √n-tightness with general service |
| Whitt (1993) "Eq. 2.24" for the mixture waiting-time distribution | **Relabelled.** That number is the Queueing ToolPak's citation label, not Whitt's own. Attribute to Whitt (1993, §2/§3.2) via the QTP reference                                                                                                                                                                                                                                                                                                                                   |
| Whitt (1993) formula (3.2) carries an `α(β/z)` error              | **Verified verbatim.** Whitt (2004), _Oper. Res._ 52(6):922–941, p. 934: _"In formula (3.2) there the Halfin-Whitt delay-probability approximation for GI/M/n/∞ is given as α(β/z) instead of α(β/√z)."_ Anything built on (3.2) needs the correction                                                                                                                                                                                                                             |

One in three inventions is a rate worth remembering the next time a report arrives with a
bibliography that reads well.

### 6b. Q2's recommendation is pointed at the wrong tool, and §5 item 6 must be re-derived

This is the finding that changes work. Round one said to replace the multiplicative reader with
Whitt's atom-at-0-plus-exponential wait convolved with the fitted service distribution. **That tool
does not apply to our service distribution.**

Abate–Choudhury–Whitt's own numerical work uses phase-type, BMAP, gamma and hyperexponential
service — never log-normal — because the exponential tail asymptote requires a finite service MGF
near the decay rate `η`, and log-normal's MGF diverges for every positive argument. The round-one
report flagged this as a caveat; round two confirms it is disqualifying rather than cautionary.

The correct asymptotic for a subexponential service tail is instead **Pakes–Veraverbeke**:

    P(W > x) ~ (ρ / (1 − ρ)) · (1 / E[S]) · ∫ₓ^∞ P(S > u) du

Pakes (1975), _J. Appl. Probab._ 12:555–564; Embrechts & Veraverbeke (1982), _Insurance: Math. and
Economics_ 1:55–72; textbook statement in Foss, Korshunov & Zachary, _An Introduction to
Heavy-Tailed and Subexponential Distributions_ (Springer, 2nd ed. 2013).

**And it comes with its own warning.** Abate, Choudhury & Whitt (1994), _Queueing Systems_
16:311–338, state that asymptotic approximations with long-tail service _"can be remarkably
inaccurate for typical x values of interest"_ — which is the region we read, not the far tail.

**No published study gives a σ-indexed quantile at which the log-normal waiting-time tail departs
from exponential behaviour.** Our corpus runs σ ≈ 0.5–0.8 (p99/p50 of 3.3 to 6) and the literature
is silent exactly there. Both closed-form tail routes are therefore unsupported in our regime, which
is the second independent confirmation of §2.1's note in `docs/MODEL.md` that
`tests/queueing-closed-form.test.ts` is the only instrument.

### 6c. Q12 is confirmed on both counts, and the derivation appears to be novel

§3's third challenge argued that a 3×3 CTMC cannot produce an open fraction from a deterministic
failure rate, and that the mechanism has to be sampling noise over an evaluation window. Round two
checked four production breakers:

| Library                 | Evaluation window                                        | Minimum-volume guard                |
| ----------------------- | -------------------------------------------------------- | ----------------------------------- |
| Hystrix                 | 10 s rolling (`metrics.rollingStats.timeInMilliseconds`) | `requestVolumeThreshold` = 20       |
| Resilience4j            | 100 calls, or N seconds (`slidingWindowType`)            | `minimumNumberOfCalls` = 100        |
| Envoy outlier detection | 10 s `interval`                                          | `success_rate_request_volume` = 100 |
| Polly                   | 30 s `SamplingDuration`                                  | `MinimumThroughput` = 100           |

**Every one carries both**, and the rationale is in their own documentation. Hystrix: _"If below this
number the circuit will not trip regardless of error percentage."_ Polly: the guard exists so _"the
circuit reacts only when statistically significant, and does not trip in 'slow' periods."_ Resilience4j:
_"if only 9 calls have been evaluated the CircuitBreaker will not trip open even if all 9 calls have
failed."_

So a window is an irreducible input to any derived open fraction — §2c's cost 1 is confirmed by four
independent implementations rather than argued — and a low-traffic breaker is known to decide
noisily, which is the phenomenon the binomial reconstruction predicts and these guards exist to
suppress.

**Nothing published derives the open fraction this way.** The search found no work computing the
steady-state open fraction from `p` plus window, threshold, open duration and probes via
binomial-within-window sampling and renewal-reward. Closest prior art is Mendonça, Aderaldo, Cámara
& Garlan, "Model-Based Analysis of Microservice Resiliency Patterns", ICSA 2020 — PRISM CTMC model
checking, which computes expected total and contention TIME rather than an open fraction, models the
threshold as a count of consecutive failures (`MAX_ERR = 2`) rather than a proportion of N, and does
no renewal-reward duty-cycle derivation. The pattern itself originates with Nygard, _Release It!_
(2007), which is qualitative.

**That reclassifies the item.** It stops being a capability we declined twice and becomes one whose
derivation would be an original contribution, with four production libraries confirming its shape.
The schema field it needs (§2c, cost 1) is unchanged.

### 6d. Q13 is answered harder than it was asked

§3's fourth challenge said backoff changes _when_ an attempt lands, not _how many_, and that a
steady-state rate model has no _when_. Aldous (1987), _IEEE Trans. Inf. Theory_ 33(2):219–223, gives
a theorem for the model we actually are — infinite population, rate-driven: binary exponential
backoff is unstable, the asymptotic rate of successful transmissions being zero, _"however small the
arrival rate."_

So in an OPEN model backoff does not bound steady-state offered load at all. It bounds it only in
closed, finite-population models (Kleinrock & Lam 1975; Metcalfe & Boggs 1976). What bounds it in
practice is the retry **budget** — which the schema already carries and the solver already reads.

Soften before quoting: Aldous covers the infinite-population binary-exponential case; the general
conjecture is proven only for λ ≥ 0.42 (Goldberg et al., _SICOMP_ 2004).

### 6e. Two citations worth adding on their own merits

- **Whitt (1992)**, "Understanding the efficiency of multi-server service systems", _Management
  Science_ 38(5):708–723 — the standard reference for the economies-of-scale/pooling principle
  behind §2.2's per-replica note, and the source of the two-part structure (an infinite-server
  approximation for the delay probability, a single-server approximation for the conditional wait).
- **An accuracy guardrail with a number**: the asymptotic delay-probability function α(β) is a good
  approximation for M/M/n _"provided that ρ is not too small (e.g., when the actual delay probability
  is greater than or equal to 0.10)"_ — Whitt (2004), p. 923, against Table 13 of Whitt (1993), which
  is itself measured against the exact tables of Seelen, Tijms & van Hoorn (1985).

### 6f. Corrections to make wherever these are quoted

1. Google SRE's per-request 3-attempt and per-client 10%-ratio retry budgets are **Chapter 21,
   "Handling Overload"** — not Chapter 22, which holds the cascading-failure amplification framing.
2. Do not attribute log-normal numerical examples to ACW (1995/1996). They use phase-type and
   related transform-tractable families.
3. Circuit-breaker defaults are **version-specific**. Pin them: Hystrix wiki final (2017),
   Resilience4j v2.2.0, Envoy api-v3, Polly v8.

### 6g. What round two did not settle

Its own caveats, kept because they bound everything above. Halfin & Whitt (1981), Whitt (1993) and
ACW II (1996) are paywalled and were confirmed through authoritative citing primaries rather than
the original pages, so exact theorem, equation and table numbers need checking before they are
printed. The Foss–Korshunov–Zachary theorem number is inferred from the book's structure. And the
"nothing published derives the breaker open fraction" result is bounded by search coverage — a
negative that cannot be proven, only failed to be disproven across several phrasings.

One provenance oddity worth recording: the report notes its own prompt named a co-author, "João
Aparecido", who is not on the ICSA 2020 paper. That name did not come from the challenge document,
so something upstream introduced it — a reminder that a fabricated detail can enter through the
question as easily as through the answer.
