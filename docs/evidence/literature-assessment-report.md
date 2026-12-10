# Literature Assessment of KZKT's Solver Model — Q1–Q15

## TL;DR

- KZKT's core modelling choices are **mainstream and defensible**: Allen–Cunneen/Kingman for the mean wait, log-normal service, Little's-Law parallelism, and a monotone fixed point for retry amplification are all textbook-standard, and the 2026-09-01 replacement of the bare M/M/1 factor was clearly correct.
- The **single most dangerous gap is Q2**: turning a _mean-wait_ ratio into _tail quantiles_ by multiplying both quantiles by one factor is not how the literature obtains a tail quantile, and the model's own audit (defect 4) already shows it errs in the **UNSAFE** direction on the p50 at wide parallelism. The literature has a named, better decomposition (atom-at-0 + exponential conditional wait; the QED/Halfin–Whitt many-server regime) that matches the model's own additive-vs-multiplicative intuition.
- **No published result contradicts any in-house measurement in §5** — the literature corroborates them — but three areas (Q2 tail shape, Q8 skew defects, and the degenerate exceedance of defect 1) are where the literature suggests the model is or could be reporting a system **healthier than it is**.

---

## Key Findings

1. **Q1 (Allen–Cunneen):** Standard and well-validated for the _mean_; the (Ca²+Cs²)/2 form is the canonical two-moment G/G/m approximation (Whitt 1993; Bolch et al.). Accuracy is good for engineering purposes, degrading at low delay probability and high Cs². Corroborates §5.1.
2. **Q2 (tail quantiles):** The multiplicative-mean-ratio approach is **idiosyncratic** for tails. The literature standard is an exponential tail asymptote above the ~80th percentile (Abate–Choudhury–Whitt) convolved with the service distribution, and the many-server "additive shift" is the recognized QED/Halfin–Whitt phenomenon. The model's §5.2/defect-4 intuition is correct and has published names.
3. **Q3 (Little's-Law parallelism):** Standard operational analysis; median-for-mean softness acknowledged and in the safe direction. USL is a legitimate alternative parameterization but needs fitted data the tool does not collect.
4. **Q4 (retry fixed point):** The "storm converges to a terrible fixed point" framing is exactly the modern metastable-failure literature (Bronson et al.; Huang et al.).
5. **Q5 (per-replica vs pooled):** Per-replica M/M/c is the right _pessimistic_ default for a load-balanced fleet; the pooling penalty is real and largest near saturation, but interacts with skew.
6. **Q6–Q10:** Log-normal service is a defensible consensus choice; Fenton–Wilkinson is standard with a known tail weakness; the sharding parameterization is serviceable but the write-charge is a non-quorum simplification; the reach-gate and M/M/1/K loss decomposition are standard idealizations.
7. **Q11–Q15:** MVA/LQN solvers, steady-state circuit-breaker Markov models, closed-form backoff corrections, timeout-conditioned attempts, and fluid/mean-field/matrix-analytic methods are all real, mostly deterministic, and mostly compatible with the browser constraint — these are the places the project has under-explored.

---

## Details

### TIER 1 — The load-bearing choices

#### Q1. Kingman / Allen–Cunneen for M/G/c

**(a) Standard, marginal, or idiosyncratic?** **Standard.** The Allen–Cunneen form `W ≈ W_{M/M/c} × (Ca²+Cs²)/2` is the workhorse two-moment approximation for the G/G/m mean wait and appears in every performance-engineering textbook and in production tools (Arena, the Queueing ToolPak, QueueSim). It is a direct multi-server generalization of Kingman's G/G/1 formula.

**(b) Canonical citations.** Bolch, Greiner, de Meer & Trivedi, _Queueing Networks and Markov Chains_ (the standard reference for the Allen–Cunneen formula); Ward Whitt (1993), "Approximations for the GI/G/m Queue," _Production and Operations Management_ 2(2):114–161 (the canonical survey and the basis of QNA); Gross, Shortle, Thompson & Harris, _Fundamentals of Queueing Theory_; Kingman (1962), "On queues in heavy traffic." For the network-decomposition family, Whitt (1983), "The Queueing Network Analyzer."

**(c) Named alternatives and their trade-off in this regime (c=15–200, ρ=0.7–0.99, Cs²≥1).**

- **Whitt's QNA two-moment refinements** (1993): add corrections for the delay probability and service variability; recommended over bare Allen–Cunneen when the delay probability is low or Cs² is high. Same computational cost (closed form).
- **Krämer & Langenbach-Belz (1976)** GI/G/1 correction: multiplies Kingman by an exponential factor `g(ρ, Ca², Cs²)` that improves accuracy at low-to-moderate ρ where raw Kingman over-predicts; cheap, widely cited as the standard G/G/1 refinement.
- **Kimura (1986, 1994)** two-moment M/G/c and GI/G/c approximations; among the more accurate closed-form multi-server forms.
- **Ma & Mark** M/G/c approximation; similar cost.
- **Diffusion / heavy-traffic (Halfin–Whitt) limits:** most accurate as ρ→1 with large c (the QED regime the corpus lives in), still closed form — see Q2.

For **moderate-to-large c with heavy-tailed (log-normal) service**, the modern reference recommendation is Whitt's QNA-family two-moment forms or a diffusion/QED approximation; Allen–Cunneen is accepted as the simplest adequate baseline. There is **no widely adopted closed-form correction specific to log-normal service** for the mean; the two-moment forms use only Cs² and are insensitive to the log-normal shape beyond that.

**(d) Contradiction with §5?** **None.** §5.1 — Erlang-C alone is 84% high on deterministic service and 56% low on heavy-tailed service, and the variability term brings both within ~1% — is exactly what the two-moment literature predicts (the correction `(Ca²+Cs²)/2` is <1 for deterministic-ish service and >1 for heavy-tailed). The literature **corroborates** §5.1.

**Unsafe-direction note:** The median-for-mean softness (§2.1) makes `c` understated and congestion **overstated** — the _safe_ direction. Allen–Cunneen itself introduces no unsafe mean-wait error in this regime.

---

#### Q2. Quantiles from a mean-wait approximation — THE HIGHEST-VALUE QUESTION

This is the model's own known **unsafe** error (defect 4: p50 understated 2–8% at wide parallelism). The question: what does the literature say is the right way to get a _tail quantile_ out of a closed-form queue, and is the additive-vs-multiplicative regime split a recognized phenomenon?

**(a) Standard, marginal, or idiosyncratic?** Applying a **single mean-wait ratio multiplicatively to both quantiles is idiosyncratic** as a way to obtain a tail. The literature does not scale a quantile by a mean ratio; it models the _distribution_ of the wait and convolves it with the service distribution.

**(b) The canonical way to get a tail quantile — two established results.**

**(i) The exponential tail asymptote (single most relevant result).** In great generality the FCFS waiting-time tail is asymptotically exponential:
`P(W > x) ≈ α·e^{−ηx}`, with η the _asymptotic decay rate_ and α the _asymptotic constant_; the (100p)th percentile is `w_p ≈ (1/η)·ln(α/(1−p))`. This is **Abate, Choudhury & Whitt (1995), "Exponential Approximations for Tail Probabilities in Queues, I: Waiting Times," _Operations Research_ 43(5):885–901**, and its companion **(1996), "…II: Sojourn Time and Workload," _Operations Research_ 44(5):758–763.** Whitt's summary: the wait, sojourn time and workload "are often well approximated by an exponential asymptote for 80th percentiles or above," and the percentile form "is usually remarkably good for p ≥ 0.90" (relative error <0.1% at the 80th percentile at ρ=0.8 with the exact constants).

Crucially for KZKT, ACW-II supplies the **sojourn-time-from-waiting-time convolution** the model needs: since sojourn `T = W + V` (wait plus service, independent), T, W and the workload share the **same decay rate η**; only the constant changes, `α_T = α_W·E[e^{ηV}] > α_W` (their Theorem 1). This is the principled version of "read the p95/p99 off a distribution": model the wait as (atom at 0 of mass `1−P(W>0)`) + (exponential positive part), then convolve with the fitted service distribution.

**(ii) The two-moment waiting-time _distribution_ (not just the mean).** Whitt (1993, §2 and §3.2) approximates the full GI/G/m waiting-time distribution as a **mixture: an atom at 0 of size `1 − P(W>0)`, plus, conditional on waiting, an approximately exponential part with mean `E[W]/P(W>0)`**, where P(W>0) is a two-moment modification of the Erlang-C / Halfin–Whitt delay probability. This is the closed-form, browser-cheap object the model should read quantiles from, and it is the recognized standard. (Note: Whitt 1993's delay-probability formula carried a known error — `α(β/z)` where it should be `α(β/√z)` — corrected in Whitt (2004), "A Diffusion Approximation for the G/GI/n/m Queue," _Operations Research_ 52(6):922–941, p. 934; this matters at large c and should be used in the corrected form.)

**(c) The additive-vs-multiplicative regime split — is it a named phenomenon? Yes.** The model's §2.2/defect-4 intuition (multiplicative widening at c=1, near-constant additive shift at wide c) is precisely the distinction between **conventional single-server heavy traffic** and the **many-server QED / Halfin–Whitt regime**:

- **Single server (c=1):** Kingman heavy traffic — the waiting time is asymptotically exponential with mean ∝ 1/(1−ρ), so the whole distribution _widens/spreads_ as ρ→1 and the p99 inflates more than the mean. Multiplicative inflation is right here.
- **Many servers (large c):** In the **Quality-and-Efficiency-Driven (QED) / Halfin–Whitt regime** — **Halfin & Whitt (1981), "Heavy-traffic limits for queues with many exponential servers," _Operations Research_ 29(3):567–588, DOI 10.1287/opre.29.3.567** — the scaling is `√n(1−ρ)→β`, the probability of waiting stays in (0,1), and **the wait itself is of order O(1/√n)** (Halfin & Whitt (1981), Proposition 2.1, for M/M/n; Gamarnik & Goldberg (2013), _Ann. Appl. Probab._ 23(6):2382–2419, for general service) — a small, near-constant additive increment on top of service. The sojourn time ≈ service + small constant delay, so the _relative_ distribution narrows and the p50 inflates proportionally more than the p99 — exactly defect 4.

There is a **published interpolation**: the QD / QED / ED taxonomy (`ρ = 1 − β·n^{−α}`, with α=1/2 the QED knife-edge), surveyed in **van Leeuwaarden, Mathijsen & Zwart (2019), "Economies-of-Scale in Many-Server Queueing Systems: Tutorial and Partial Review of the QED Halfin–Whitt Heavy-Traffic Regime," _SIAM Review_, DOI 10.1137/17M1133944.** Notably the QED conditional-wait exponent is `θ* = 2β/(Ca²+Cs²)` — the **same `(Ca²+Cs²)` combination** as Kingman, an explicit bridge between the c=1 and large-c regimes. A named multi-server exponential-tail result for c>1 is **Takahashi (1981), "Asymptotic Exponentiality of the Tail of the Waiting-Time Distribution in a PH/PH/c Queue," _Adv. Appl. Probab._ 13:619–630.**

**(c-alt) Cheaper alternatives that stay browser-interactive.** The exponential-tail / atom-plus-exponential approach is closed form and O(1) per node — no numerical integration or matrix solve, meeting constraint 3. The in-house "quantile-of-sum" reading (§5.3: convolve fitted service with the two-point-exponential M/M/c wait) is the same idea and was measured to roughly halve the error where Cs² is passed through. Harchol-Balter, _Performance Modeling and Design of Computer Systems_, is the canonical textbook for getting distributions (not just means) out of these models.

**(d) Contradiction with §5? No contradiction, strong corroboration — but the UNSAFE flag stands.**

- §5.2's simulation table is exactly consistent with QED theory: at c=36, ρ=0.9, sim p99 inflation (1.03) is _smaller_ than p50 inflation (1.10) — the many-server narrowing; at c=1 the p99 inflation dwarfs the mean — the single-server widening. The literature confirms §5.2 and confirms a purely additive wait understates the c=1 p99 (the "additive p99" column).
- **UNSAFE flag (urgent):** defect 4's p50 understatement (2–8%) is real and the literature says it is intrinsic to the multiplicative form at wide c. Reporting a p50 lower than reality makes the system look healthier on the headline median. The fix the literature points to is the atom-plus-exponential / convolution reading. The §5.3 caveat — that on the shipped registry the Cs² floor overstates congestion by about as much as the multiplicative form understates the p50 tail, so the two are entangled — is correct and load-bearing: fixing only the quantile reader without also revisiting the Cs² floor could _expose_ the unsafe p50 error. This is the single highest-value place for the project to invest.

**⚠ Log-normal MGF caveat (load-bearing).** Log-normal service has **no finite moment generating function** (E[e^{sV}]=∞ for all s>0), so the ACW pure-exponential-tail theorem does not strictly apply to log-normal service — it applies cleanly to phase-type/hyperexponential (finite-MGF) service. In practice the exponential sojourn tail is an _engineering_ approximation for log-normal (or one first fits a phase-type surrogate, cf. Q6). Treat the exponential-tail quantile as an approximation, not a theorem, for the shipped service model.

---

#### Q3. Deriving parallelism from `rps × p50` (Little's Law at capacity)

**(a) Standard.** Using `L = λW` to infer number-in-service (hence server count at saturation) is textbook **operational analysis**. Setting `c = rpsPerReplica × p50` is Little's Law at capacity — the concurrency at saturation _is_ the parallelism.

**(b) Canonical citations.** Lazowska, Zahorjan, Graham & Sevcik, _Quantitative System Performance_ (1984) — the standard text on operational laws, bottleneck analysis, and the interactive response-time law `R = N/X − Z`; Denning & Buzen (1978), "The Operational Analysis of Queueing Network Models," _ACM Computing Surveys_ 10(3):225–261; Little (1961). On robustness, Buzen recounts that even deliberately mis-specified operational models "predicted throughput to within 5 percent of the true value and response time to within 25 percent" (Denning, "Rethinking Randomness: An Interview with Jeff Buzen," _Ubiquity_, ACM, Aug 2016).

**(c) Alternatives.** The **Universal Scalability Law** (Gunther, _Guerrilla Capacity Planning_; USL `C(N) = N/(1 + α(N−1) + βN(N−1))`, α=contention, β=coherency/retrograde) is the main alternative for "how does throughput/latency respond to load." **Verdict for KZKT:** USL is a _regression_ model needing multiple measured throughput-at-load points to fit α and β — which registry defaults do not provide — and it models throughput scaling, not a queue's latency-vs-ρ curve. It would be a better fit only for a component the user has load-tested at several concurrencies; as a default-registry mechanism it is worse than the M/G/c queue because it cannot be parameterized from `(rps, p50, p99)` alone. Amdahl's law is the β=0 special case.

**(d) Contradiction with §5?** None. The median-for-mean issue is acknowledged in §2.1 and is in the **safe** direction (understates c → overstates congestion). The literature agrees the mean is the correct input; no source contradicts the measured 14–35% gap.

---

#### Q4. Fixed-point iteration for retry amplification

**(a) Standard and, in framing, current.** Load-dependent failure feedback solved by iteration to a fixed point is standard in queueing-network decomposition (QNA solves traffic equations by fixed point). The specific "retry storm = amplification at a settled bad fixed point, not divergence" framing matches the state of the art.

**(b) Canonical citations.** **Bronson, Charapko, Aghayev & Zhu (2021), "Metastable Failures in Distributed Systems," _HotOS '21_** — introduces metastable failures as self-sustaining degraded states driven by work amplification (retries, caches). **Huang et al. (2022), "Metastable Failures in the Wild," _OSDI '22_** — empirical study refining the definition into workload-amplification vs capacity-degradation. Habibi et al. (2023) apply queueing theory and CTMCs to the retry-storm case. Marc Brooker's writing is the practitioner summary. For retries/backoff/budgets: Google SRE book; Amazon Builders' Library, "Timeouts, retries, and backoff with jitter" (Brooker). The `E[attempts] = (1−p^N)/(1−p)` geometric series and `p^N` residual are elementary and standard.

**(c) Alternatives.** DES or CTMC simulation of the retry loop (Habibi et al.) captures the _transient_ trigger→stuck dynamics a steady-state fixed point cannot — genuinely out of closed-form reach (see Q15). For existence/uniqueness of the monotone fixed point: **Tarski's fixed-point theorem** guarantees a least fixed point for a monotone map on a complete lattice, justifying the Kleene (non-decreasing) iteration from the minimum state in §2.5. The **`ceil` autoscaling discontinuity** breaks continuity, so Brouwer/Banach do not apply; but a `ceil` of a monotone function is still monotone, so Tarski's _least_ fixed point still exists — **uniqueness, however, is not guaranteed** and oscillation between adjacent `ceil` steps is theoretically possible. The 1500-solve empirical check is the right mitigation, not a proof.

**(d) Contradiction with §5?** None. The metastable-failure literature strongly **corroborates** the "converges to a terrible fixed point" framing and the point that non-convergence is the narrower, less-interesting case.

**Unsafe-direction note:** Retries re-enter as offered load and `served` is capped, so amplification is captured. The stated omission that a breaker "cannot trip" (no clock) means the model cannot show a breaker _arresting_ a storm — conservative (pessimistic), i.e. the safe direction.

---

#### Q5. Per-replica M/M/c vs pooled M/M/(Nc)

**(a) Standard and defensible as a pessimistic default.** Modelling a load-balanced fleet as N independent M/M/c queues at the shared ρ, rather than one M/M/(Nc), is correct when each replica has its own accept queue and the balancer is not JSQ-perfect. It is pessimistic — a pooled queue is always at least as good.

**(b) Canonical citations.** The pooling benefit is the classic resource-pooling / economies-of-scale result — a single M/M/(Nc) has lower wait than N M/M/c at the same ρ, most pronounced near saturation. Load-balancing policy literature: Mitzenmacher (2001) and Vvedenskaya et al. (1996) on **power-of-d-choices**; Bramson, Lu & Prabhakar (2010) on JSQ with general service; Azar, Broder, Karlin & Upfal (1999), "Balanced Allocations"; the survey "The Power of Two Random Choices" (Mitzenmacher, Richa & Sitaraman). Halfin–Whitt QED (Q2) quantifies the pooled ideal.

**(c) Alternatives and whether they change the default.** JSQ and even power-of-two-choices get a randomly-balanced fleet **very close to the pooled ideal**: with one random choice the maximum load is ≈ `log n / log log n`, but with d≥2 choices "the maximum load is `log log n / log d + Θ(1)` with high probability" (Azar–Broder–Karlin–Upfal, via the Mitzenmacher–Richa–Sitaraman survey). So for a well-balanced fleet the _pooled_ model is nearer the truth than N-independent, meaning **the per-replica default is conservative (overstates congestion) — the SAFE direction.** The literature does **not** argue for changing the default: pessimism is acceptable, and the in-house Alibaba-trace finding (§5.9) is that the trace cannot settle the discipline question because it runs far from saturation — exactly where the two models diverge.

**(d) Contradiction with §5?** None. §5.9 correctly notes the pooling question is unresolved by the available trace; the literature confirms it only matters near saturation. **Caveat:** the pooling penalty and the skew defects (Q8) compound — a _pooled_ reading would be less pessimistic, while skew makes the busiest replica worse; the per-replica pessimism partly offsets the skew-drain overstatement, but these are two separate errors pointing opposite ways, not a principled cancellation.

---

### TIER 2 — The surrounding approximations

#### Q6. Log-normal fitted through two quantiles as the service-time distribution

**(a) Standard/defensible, with a real competitor.** Log-normal is a widely used and often best-fitting model for service/response latency, but the field is genuinely split with Pareto/Weibull/hyperexponential/phase-type for the _tail_.

**(b) Canonical citations.** Downey (2005), "Lognormal and Pareto distributions in the Internet," _Computer Communications_ 28(7):790–801, which concludes verbatim that "the evidence for long tails is inconsistent, and that lognormal and other non-long-tailed models are usually sufficient to characterize network metrics." Harchol-Balter, _Performance Modeling and Design of Computer Systems_ (phase-type and heavy-tail treatment); Feitelson, _Workload Modeling for Computer Systems Performance Evaluation_. For latency specifically, LTE/edge measurement studies find a mixture of log-normals best for the whole distribution but the double-Pareto-lognormal for the tail; Adrian Cockcroft treats response times as mixtures of log-normals.

**(c) Alternatives and trade-off.** Fitting on `(p50, p99)` rather than moments is a reasonable **quantile-matching** choice guaranteeing passage through the two carried points; the cost is that the mean and Cs² are then _derived_ and can be off if the true shape is not log-normal (a heavier-than-log-normal tail is under-modeled — an **unsafe** direction for tail metrics). **Phase-type fitting** is the standard closed-form alternative that would make several other things exact (M/PH/c has matrix-analytic sojourn distributions): **Osogami & Harchol-Balter (2006), "Closed form solutions for mapping general distributions to minimal PH distributions," _Performance Evaluation_ 63(6):524–552**, and Bobbio, Horváth & Telek on three-moment acyclic PH. A closed-form **two-moment PH fit** (Marie/Altiok: hyperexponential for Cs²>1, mixed-Erlang for Cs²<1) is cheap enough for the inner loop and yields a finite-MGF surrogate that legitimizes the Q2 exponential-tail reading. **Verdict:** log-normal-through-two-quantiles is an acceptable, cheap, dependency-free choice; a two-moment PH surrogate is the upgrade path if the project wants the Q2/Q7 tail results exact rather than approximate.

**(d) Contradiction with §5?** None. §5.9's finding on "the shape of a real service time" is consistent with log-normal-ish bodies; the literature does not contradict it. **Unsafe note:** if real service tails are heavier than log-normal (Pareto-like), the fitted p99 and derived Cs² understate the tail — partly compensated by the Cs²-floor-at-1 on the shipped registry.

---

#### Q7. Fenton–Wilkinson for a sum of truncated log-normals

**(a) Standard.** Approximating a sum of log-normals by a single log-normal via moment-matching is the Fenton–Wilkinson method — the default, oldest, simplest approach.

**(b) Canonical citations.** Fenton (1960), "The sum of log-normal probability distributions in scatter transmission systems"; Schwartz & Yeh (1982); Beaulieu & Xie. Surveys: Wu, Mehta & Zhang, "A Flexible Lognormal Sum Approximation Method"; Mehta et al. (MERL TR2006-010, TR2007-067).

**(c) Alternatives and error envelope.** The recognized ordering: **Fenton–Wilkinson is accurate in the upper tail (CDF 0.9–0.9999) but breaks down when the component σ is large**; **Schwartz–Yeh is better in the lower/body region (0.01–0.99)**; **Beaulieu–Xie and log-shifted-gamma** give parametric flexibility across regions. All are closed form / cheap; none needs per-edge integration. **Verdict for KZKT:** since the retry-wait mixture cares about the tail (timeouts cluster near T, 2T, 3T), FW's upper-tail accuracy is the right trade-off — _provided per-attempt σ is not large_, which is the model's regime (registry ratios give modest σ).

**(d) Contradiction with §5? No — the literature CORROBORATES §5.5/§5.6/§5.8.** The in-house finding that **mixing over a _discrete_ attempt count beats moment-matching the whole thing** (§2.4, §5.6: MAE 8.0%→2.0%) is exactly the FW failure mode the literature documents: a heavily truncated sum is spiky/multimodal (mass near T, 2T, 3T), and collapsing it into one log-normal smooths those into a fat tail it does not have — FW "breaks down if standard deviations are large" and misses multimodality. Keeping k discrete and applying FW _within_ each fixed-k sum is the literature-endorsed use. §5.8 (per-call beats batch fan-out) is likewise consistent.

---

#### Q8. Sharding, hot partitions and the write charge

**(a) `hottestShardShare = 1/n + skew·(1−1/n)` is a reasonable ad-hoc interpolation, not a standard named parameterization.** It linearly interpolates between perfectly even (skew=0) and fully-hot (skew=1); a serviceable knob, but not derived from a load model.

**(b) Canonical citations.** The standard skew models are the **Zipf/Zeta exponent** (canonical for skewed keys — Marc Brooker, "Hot Keys, Scalability, and the Zipf Distribution"; database-benchmark literature) and **balls-into-bins maximum-load** results (Raab & Steger; Azar–Broder–Karlin–Upfal on power-of-d; "Skew in Parallel Query Processing" for the weighted-Chernoff bound on max bin load `≈ 3 ln(1/δ)·am/p`). Gini is used descriptively.

**(c) Alternatives and trade-off.** A **Zipf(s) exponent** is the more standard, more defensible single-parameter skew knob and maps directly to a hottest-shard share at roughly the same cost. **Balls-into-bins** gives the _probabilistic_ max-load — useful because hot-shard overload arrives earlier than the mean suggests (Brooker's simulation shows errors "pick up a lot earlier than expected"). For the **write charge** "a write costs `replicas/shardCount` reads": a reasonable _replication-factor_ charge (a write hits every copy) but **not quorum-aware** — the standard quorum-capacity model charges writes `W` and reads `R` replicas with `R+W>N`, so the model's "reads scale, writes hit all copies" is the `R=1, W=N` special case (leaderless/all-copies). **Verdict:** acceptable first-order model; a quorum-parameterized charge is the better-established formulation if consistency levels are added.

**(d) Contradiction with §5?** No §5 measurement is contradicted (§5 does not measure skew accuracy). **UNSAFE flags — sharding is the second-most-concerning area after Q2:**

- **Defect 2** (`skewPenalty` not the ratio it promises under write traffic) and **defect 3** (skewed drain fleet-sized, overstating one node by 1.775× at 8×). Defect 3 is _overstatement_ (safe); defect 2's direction is unspecified — if skew is under-charged under writes, the busiest shard looks healthier than it is (**unsafe**). The literature (balls-into-bins: overload arrives earlier than the mean predicts) suggests a linear skew interpolation tends to **understate** the hottest-shard load relative to a Zipf/balls-in-bins tail — a potential unsafe bias worth checking.

---

#### Q9. The reach gate `reach > 1 − q`

**(a) A reasonable but idiosyncratic (unnamed) mixture-quantile heuristic.** The exact statement — the q-quantile of a mixture cannot lie on a branch with mass below `1−q` — is correct as a bound, but the sharp **step** it produces approximates a smooth mixture CDF.

**(b) Canonical citations.** Mixture-distribution quantiles are standard (any mixture CDF is `Σ wᵢ Fᵢ`); the tail-at-scale composition of path probabilities is **Dean & Barroso (2013), "The Tail at Scale," _CACM_ 56(2):74–80** — the `1−(1−p)^N` fan-out tail, stated verbatim as "If a user request must collect responses from 100 such servers in parallel, then 63% of user requests will take more than one second." Marc Brooker's bimodal tail-latency model is the practitioner treatment.

**(c) Alternatives and how wrong the step is.** The exact approach evaluates the mixture CDF `F(t) = Σ reachᵢ·Fᵢ(t)` and inverts numerically for the quantile — a root-find per headline quantile (cheap, O(nodes·iterations), no matrix solve). The step is _right_ when one branch dominates near the quantile and _wrong_ near `reach ≈ 1−q`, where the true quantile slides continuously as the branch crosses the tail-mass threshold. §2.4 already flags the discontinuity (share 0.49→0.51 moves headline p50 15ms→27ms). **Verdict:** a defensible cheap approximation; the smooth mixture-CDF inversion is the principled, browser-affordable alternative.

**(d) Contradiction with §5?** None (§5 does not measure the reach gate). **Unsafe note:** the step can put a branch _out_ of a quantile that a smooth mixture would keep partially _in_ — near the threshold this can under-report the headline quantile (**unsafe**) by up to the step size (the 15→27ms example shows the magnitude).

---

#### Q10. Bounded queues: loss at the ceiling, wait in the queue

**(a) Standard idealization.** The M/M/1/K reading — below saturation a finite buffer blocks essentially nothing; above saturation the blocked fraction → `1 − 1/ρ` independent of depth — is the correct _asymptotic_ decomposition and a standard teaching result.

**(b) Canonical citations.** Gross, Shortle, Thompson & Harris, _Fundamentals of Queueing Theory_ (M/M/1/K and M/M/c/K blocking); Erlang-B / Erlang loss formula for M/M/c/c; the M/G/1/K blocking formula (Keilson 1966); Bolch et al. for M/M/c/K.

**(c) Where M/M/c/K departs, and the shape of the transition.** The exact M/M/c/K blocking probability is a truncated-Poisson/geometric expression that is **smooth** through ρ=1, not a hard plateau — the real loss curve rises gradually as K fills, at a rate set by K and c. The model draws a plateau (`service + drain`) firing at capacity; the literature says the _transition region_ around ρ≈1 is smoothed and depth-dependent. For finite K the wait is bounded by the drain time (`K/μ_eff`) — exactly the model's drain plateau, so the plateau _height_ is right; the _sharpness_ of onset is the approximation. **Verdict:** correct plateau, idealized (too-sharp) transition; the exact M/M/c/K curve is closed form and cheap if smoothness is wanted.

**(d) Contradiction with §5?** No. §5.10 (old threshold at `shedAbove` produced 3.5×–1047× p99 steps; firing at capacity fixed it) is consistent with the M/M/c/K reading that the queue only fills at capacity. The literature **corroborates** the move to fire at capacity.

---

### TIER 3 — What the field does that this project has not considered

#### Q11. Other closed-form system-level performance tools

**(a) A large, mature, mostly-deterministic field the project has under-used.** Product-form queueing networks and their solvers are the established closed-form system-level tools.

**(b) Canonical citations.** **Mean Value Analysis** — Reiser & Lavenberg (1980); **BCMP networks** — Baskett, Chandy, Muntz & Palacios (1975); **Jackson networks**; Lazowska et al., _Quantitative System Performance_ (MVA for capacity planning). **Layered Queueing Networks** — Franks, Al-Omari, Woodside, Das & Derisavi (2009), "Enhanced Modeling and Solution of Layered Queueing Networks," _IEEE TSE_ 35(2):148–161; the **LQNS** solver (Franks et al., Carleton) and the **LINE / LN meta-solver** (Casale et al., Imperial — supports MVA, normalizing-constant, fluid, matrix-analytic, and CTMC paradigms per layer). **PEPA** and stochastic process algebras (Hillston). **Palladio Component Model** for model-driven performance prediction. Bolch et al. for the whole product-form apparatus.

**(c) Would MVA on a closed network answer more of KZKT's questions?** **Partly, but at an input cost the product cannot pay by default.** MVA's strengths: exact for product-form networks, cheap (O(N·K·M)), captures **simultaneous resource possession and the interactive response-time law** natively, and gives self-consistent utilizations/throughputs/response times without a hand-rolled fixed point. Its mismatches with KZKT's constraints:

- MVA is for **closed** networks (fixed population N with think time Z); KZKT is **open** (rate-driven with a traffic multiplier). Open-network MVA-like solutions exist, but the closed form is the closed model's.
- **Product-form requires assumptions KZKT deliberately violates**: no retries-as-feedback, no blocking/loss, no priority, no non-product-form scheduling. The retry storm (Q4) is precisely a non-product-form feedback MVA cannot represent — the open fixed point is the _right_ tool there.
- **LQNS is the closest published system to KZKT**: it models software servers calling lower-tier servers (simultaneous resource possession) and solves by MVA + fixed-point layer decomposition — essentially a rigorous version of KZKT's "walk the graph," with known accuracy limits and a simulator fallback.
  **Verdict:** study LQNS/LINE as prior art and borrow its layer-decomposition and two-moment station approximations, but do **not** replace the open fixed point with closed-network MVA (an input-cost regression that cannot model retries).

**(d) Contradiction with §5?** None — unexplored territory rather than a contradicted measurement.

---

#### Q12. A circuit breaker without a clock

**(a) Yes in principle — reliability engineering has a standard steady-state formulation for a repairable component, and nothing published applies it to a breaker's open fraction.** The model asserts the open fraction; the formulation could _derive_ it. The closest prior art is Mendonça, Aderaldo, Cámara & Garlan (2020), "Model-Based Analysis of Microservice Resiliency Patterns," _ICSA 2020_, which model-checks a breaker as a CTMC for expected times, not for an open fraction.

**(b) Canonical citations.** Reliability engineering models breakers/repairable components as **continuous-time Markov chains** yielding steady-state availability / open fraction from failure and repair rates (Rausand & Høyland, _System Reliability Theory_; the PFD-via-Markov chapter of Lundteigen & Rausand). **Semi-Markov / Markov-modulated** on-off source models (the breaker as a Markov-modulated arrival gate) are the standard way to represent an intermittently-open path. Habibi et al. (2023) use CTMCs for retry dynamics, with no breaker state machine.

**(c) How to get the open fraction from a failure rate without a clock.** Model the breaker as a 2- or 3-state CTMC (closed / open / half-open) with transition rates set by the _configured_ thresholds and the _derived_ failure rate: closed→open as a function of the failure rate crossing the trip threshold, open→(half-open→closed) by the reset timeout. Its **stationary distribution** gives the open fraction in closed form (solve `πQ = 0`, a 3×3 linear system — trivial cost, no clock, deterministic). This is a Markov _steady-state_ solve, not a time simulation, so it respects constraints 1, 2 and 7. **Verdict:** a concrete upgrade, built from standard reliability methods, letting the open fraction be _derived from_ the failure rate and reset config rather than user-asserted — directly addressing the §3 limitation. The cost is a 3×3 stationary solve per breaker per iteration (negligible); it introduces a mild self-consistency loop (open fraction ↔ failure rate ↔ load) that folds naturally into the existing fixed point.

**(d) Contradiction with §5?** None. A capability the model chose to omit; the literature shows the omission is not forced — a steady-state breaker is compatible with "no clock."

---

#### Q13. Backoff and jitter with no time dimension

**(a) The omission is real; the literature quantifies it and offers a closed-form correction.** Retried waits as pure sums of attempt durations omit the (often dominant) backoff delay.

**(b) Canonical citations.** Amazon Builders' Library, "Timeouts, retries, and backoff with jitter" (Marc Brooker); AWS Architecture Blog, "Exponential Backoff And Jitter" (Brooker, 2015) — the canonical full/equal/decorrelated-jitter analysis, whose comparison finds the call counts are "approximately the same for 'Full' and 'Equal' jitter, and higher for 'Decorrelated' … The no-jitter exponential backoff approach is the clear loser." Google SRE book (retry budgets). Ethernet/ALOHA backoff analysis is the classical root.

**(c) Closed-form correction.** For **capped exponential backoff** with base `b` and cap `M`, the expected added delay before attempt `k` under full jitter is a geometric partial sum `E[backoff_k] = Σ_{i=1}^{k-1} min(b·2^{i-1}, M)/2` (the `/2` because full jitter draws uniformly in `[0, cap]`). The total expected added wait for a request making `k` attempts is that partial sum; mixed over the attempt-count distribution the model already computes (§2.4), this is an **O(1) closed-form additive correction per edge** — no integration, no state. **Verdict:** cheap, deterministic, compatible; the model could add expected-backoff as an additive term without violating any constraint. Omitting it **understates** retried latency — an unsafe bias for any retried path — although omitting backoff's _load-reduction_ effect simultaneously overstates load (safe); the two partially offset on load but the latency understatement is genuine.

**(d) Contradiction with §5?** None. §5 does not measure backoff (the §5.6 retry-wait estimator is validated against a simulation that presumably also omits backoff, so the estimator is internally consistent — but both omit backoff delay).

---

#### Q14. Correlated attempts (timeout-conditioned attempt distribution)

**(a) The issue is real and has a standard treatment.** Drawing every attempt from the full service distribution is wrong: a timing-out attempt takes exactly `T` (a point mass at the timeout), and a _successful_ attempt is drawn from the service distribution **truncated to `[0, T]`** (conditioned on completing before timeout).

**(b) Canonical citations.** This is the standard **truncated/conditioned distribution** treatment; the timeout-conditioned attempt is a two-component mixture: mass `P(X>T)` at `T` (timed out) plus the truncated `X | X≤T` (succeeded). The Amazon Builders' Library discusses the false-timeout rate explicitly (Amazon chooses an acceptable rate of false timeout); the hedged/tied-request analysis in Dean & Barroso (2013) treats the same conditioning.

**(c) Alternatives and cost.** The correct per-attempt distribution is `P(timeout)·δ_T + (1−P(timeout))·(X|X≤T)`; the mean and quantiles of the truncated log-normal are closed form using the model's existing Φ and `exceedance` reader. **Verdict:** the model's §3 caveat ("a timing-out attempt is drawn from the served population") and defect 1 (exceedance reads a zero-width pair as exponential) are the two places this bites; the correction is closed-form and cheap. **This is where defect 1 becomes UNSAFE:** reading a constant-service (zero-width) node as exponential reports it timing out 2.5% at T=8ms when the truth is 100% — reporting the node _healthier_ than reality on the exceedance/timeout metric, and it feeds the retry/failure loop.

**(d) Contradiction with §5?** None directly. §5.6's validation used cases _with_ timeouts and found the discrete-mixture estimator accurate, implicitly handling the k-count mixing correctly; but the _per-attempt_ conditioning (point mass at T) is a separate refinement the literature endorses and defect 1 shows is currently mishandled at the degenerate end.

---

#### Q15. Where the field says closed form provably cannot go

**(a) There are well-characterized limits, and a rich deterministic middle ground the project has not fully exploited.**

**(b) Canonical citations.** Whitt (2002), _Stochastic-Process Limits_, on when heavy-traffic/fluid limits hold; Kurtz's theorem for fluid (mean-field) limits; Neuts, _Matrix-Geometric Solutions in Stochastic Models_ for matrix-analytic methods; Halfin–Whitt for the many-server regime, and Reed (2009) for its process-level diffusion limits; the LINE/LN meta-solver documentation (Casale) for the practical menu of paradigms.

**(c) What requires DES/trace, and the deterministic middle ground.**

- **Provably beyond closed form (need DES or trace):** (i) _transient_ dynamics — the metastable trigger→stuck→recover trajectory over time (Q4/Q12); a steady-state fixed point gives the bad equilibrium but not time-to-enter or time-to-recover. (ii) Rare-event probabilities deep in the tail (beyond ~p99.99) where asymptotics are loose and importance sampling / RESTART is needed. (iii) Strongly correlated/bursty arrivals with long-range dependence, and complex scheduling (priority + preemption + finite buffers together) that break product form. (iv) Anything depending on the _joint_ distribution across nodes rather than marginals.
- **Deterministic, cheap middle ground the project could adopt:** **(1) Fluid / mean-field limits** (Kurtz) — deterministic ODEs approximating large-N behavior, used in LINE for load-balancing networks; a principled large-fleet limit. **(2) Matrix-analytic / matrix-geometric methods** (Neuts; QBD processes) — deterministic, give _distributions_ (not just means) for PH/PH/c queues, at the cost of a small matrix iteration per station (borderline for per-drag interactivity at 200 servers, feasible if cached). **(3) Diffusion / QED approximations** (Q2) — deterministic closed form, the best tail approximation in this regime. **(4) The atom-plus-exponential distributional reading (Q2).** **Verdict:** the rejection of DES is well-justified by constraint 3 and the input-accuracy argument, and the literature agrees DES's incremental accuracy is unjustified when inputs are two quantiles. The genuinely-unreachable class is _transient_ metastability timing — which the project correctly scopes out (§2.5 reports the fixed point, not the trajectory). Matrix-analytic and QED methods are the deterministic upgrades that stay within budget.

**(d) Contradiction with §5?** None. §5.4 (burstiness moved p99 7% where the old model was off 400%) supports the decision that arrival-process richness (a common DES motivation) is second-order here — the literature agrees Ca² matters less than service variability and load in this regime.

---

## Recommendations

**Stage 1 — Urgent (unsafe-direction errors).**

1. **Fix the Q2 tail-quantile reader (highest value).** Replace the multiplicative-mean-ratio-applied-to-both-quantiles with an **atom-at-0 + exponential-conditional-wait** distribution (Whitt 1993 §3.2, corrected delay probability per Whitt 2004) convolved with the fitted service distribution (Abate–Choudhury–Whitt sojourn result), or equivalently adopt the in-house §5.3 quantile-of-sum reading. Do this **together with** revisiting the Cs² floor, because §5.3 warns they are entangled — fixing one alone can expose the unsafe p50 understatement. Benchmark against the §5.2 simulation table; success threshold: p50 error crosses from −2…−8% to within ±2%, p99 stays within the current −2…+40% band or better.
2. **Fix defect 1 (exceedance on zero-width pairs)** with the truncated-distribution / point-mass-at-T treatment (Q14). A constant-10ms service reported as 2.5% timeout at T=8ms reports the node healthier than reality and feeds the retry loop. Threshold: exceedance of a degenerate pair returns the step (0 or 1), with a narrow smoothing band only if the slider artifact is genuinely unacceptable.
3. **Audit sharding defect 2's direction under write traffic** (Q8). If it under-charges the hottest shard, that is unsafe; compare the linear `hottestShardShare` against a Zipf/balls-into-bins max-load to check whether the linear interpolation systematically understates hot-shard load.

**Stage 2 — High-value capability upgrades (compatible with all constraints).** 4. **Derive the circuit-breaker open fraction from a 3-state steady-state CTMC** (Q12) instead of asserting it — a 3×3 stationary solve folds into the existing fixed point and removes a user-asserted input. 5. **Add a closed-form expected-backoff additive term** to retried waits (Q13) — O(1) per edge, removes a latency understatement. 6. **Add the timeout-conditioned per-attempt distribution** (Q14) — closed form, improves every retried/timeout path.

**Stage 3 — Study prior art before the next architecture change.** 7. **Study LQNS / LINE** (Q11) as direct prior art for the graph-walk-plus-fixed-point; borrow layer-decomposition and two-moment station approximations. Do **not** replace the open fixed point with closed-network MVA (input-cost regression; cannot represent retries). 8. **Consider a two-moment phase-type service surrogate** (Q6, Osogami–Harchol-Balter) if the project wants the Q2/Q7 tail results exact rather than engineering approximations — this also legitimizes the exponential-tail reading for what is currently a no-finite-MGF log-normal.

**What would change these recommendations:** if a production trace shows the shipped fleet running near saturation (unlike §5.9's Alibaba trace), the per-replica-vs-pooled question (Q5) becomes live and the pooling penalty must be revisited. If measured service tails prove heavier than log-normal (Pareto-like), Q6's phase-type/Pareto upgrade moves up in priority.

---

## Caveats

- **No published result contradicts any §5 in-house measurement.** The literature corroborates §5.1 (variability term), §5.2 (many-server narrowing / single-server widening), §5.4 (burstiness second-order), §5.6–5.8 (discrete-k mixing beats whole-sum moment-matching; per-call beats batch), and §5.10 (fire the drain plateau at capacity). This is a strong sign the model is well-grounded.
- **The log-normal-no-finite-MGF caveat** means the Q2 exponential-tail results are engineering approximations for the shipped service model, rigorous only under a phase-type surrogate — do not present them as theorems.
- Several "unsafe" flags are **small in magnitude** (defect 4's p50 at 2–8%; the reach-gate step at the threshold) but matter because §7 treats reporting-healthier-than-reality as the only urgent class. The largest unsafe exposure is the interaction in Q2 (quantile reader × Cs² floor) and the degenerate exceedance in defect 1.
- Fixed-point **uniqueness** under the autoscaling `ceil` discontinuity (Q4) is not proven; Tarski gives existence of a least fixed point, but oscillation between adjacent `ceil` steps is theoretically possible. The 1500-solve empirical check is a mitigation, not a proof.
- The circuit-breaker CTMC (Q12) and backoff (Q13) upgrades introduce mild new self-consistency loops; they fold into the existing fixed point but should be checked for convergence.
- **Sourcing thinness:** no authoritative source provides a clean numeric error envelope for the _specific_ combination (two-moment waiting-time distribution, ρ up to 0.99, c up to 200, log-normal service); the published accuracy figures are for single-server tail percentiles (ACW: <0.1% at the 80th percentile at ρ=0.8 with exact constants) or two-moment means (Whitt 1993 vs Seelen–Tijms–van Hoorn tables). Any KZKT-specific envelope would need to be generated in-house against the §5 testbed — which is precisely what §5.2 already partially provides.
