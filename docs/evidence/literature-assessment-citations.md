# Citation Verification Report — KZKT Queueing-Theory Solver Technical Document

_Round two of the literature assessment. Answers the eight challenges in
`docs/evidence/scope-literature-assessment.md` §3. Received 2026-09-02._

## TL;DR

- Most citations verify, but two must be corrected: (1) the "wait is O(1/√n) in the QED regime" claim should NOT be cited to Reed (2009) — Reed proves only fluid/diffusion _process_ limits and does not treat steady-state waiting time; cite Halfin & Whitt (1981) for M/M/n and Gamarnik & Goldberg (2013) for general-service steady-state tightness. (2) The Whitt (1993) mixture-distribution equation for the full waiting-time distribution is cited by the Queueing ToolPak as "Equation 2.24," which is a QTP internal reference, not verified as Whitt's own numbering; and Whitt (1993) formula (3.2) carries a known α(β/z)-vs-α(β/√z) error confirmed by Whitt (2004).
- All four production circuit-breaker defaults (Hystrix, Resilience4j, Envoy, Polly) verify against official docs, and every one carries BOTH an evaluation window/sliding count AND a minimum-volume guard — directly supporting the document's core claims.
- No published work derives the circuit-breaker "open fraction" via binomial-within-window plus renewal-reward reasoning; the closest is the ICSA 2020 PRISM CTMC paper, which computes expected-time metrics, not the open-state fraction. Treat that derivation as novel.

## Key Findings

### A1. Reed (2009), "The G/GI/N queue in the Halfin–Whitt regime" — PARTIALLY VERIFIED (citation misuse identified)

- **Exact source:** Josh Reed, _Annals of Applied Probability_ 19(6):2211–2269 (December 2009), DOI 10.1214/09-AAP609; arXiv:0912.2837.
- **(a) Main results — VERIFIED.** Deterministic fluid limit and a process-level diffusion limit for the centered, √N-scaled number-in-system process. Theorem 4.1 (fluid), Theorem 5.1 (diffusion), Corollary 5.2 (renewal-function characterization reducing to Halfin–Whitt for exponential service).
- **(b) No steady-state waiting-time result — VERIFIED.** The citing flexible-server tightness literature states: "In Reed (2009), process-level weak convergence for an open system with a general service time distribution in the QED regime was established; steady-state measures were not considered, since no closed form expressions are known to exist." The paper contains no O(1/√n) waiting-time statement.
- **(c) Scaling as stated — VERIFIED.** ρ^N = λ^N/N and "√N(1−ρ^N) → β as N → ∞", queue length centered by its fluid limit and normalized by √N.
- **Conclusion:** Do NOT cite Reed (2009) for "the wait is O(1/√n)". Cite Halfin & Whitt (1981) for M/M/n and Gamarnik & Goldberg (2013) for general service. Reed may be cited only for process-level fluid and diffusion limits.

### A2. Halfin & Whitt (1981) — VERIFIED (via primary-citing sources)

- **Exact source:** S. Halfin and W. Whitt, _Operations Research_ 29(3):567–588 (1981), MR629195.
- **Delay-probability limit — VERIFIED as Proposition 2.1**, per Janssen & van Leeuwaarden (arXiv:1706.09440): "The probability of delay in the M/M/s_λ queue has the non-degenerate limit lim P(W>0) = α ∈ (0,1)", under ρ ~ 1 − Bn^(−1/2). α(β) = [1 + βΦ(β)/φ(β)]^(−1) (also Whitt 2004, eq. 0.2, p. 922).
- **Wait of order 1/√n — VERIFIED (Little's-law form).** arXiv:1706.09440 eq. (1.14): "√s_λ E[W^(s_λ)] = P(W^(s_λ)>0)/((1−ρ_{s_λ})√s_λ) → g(β)/β =: h(β)" — mean wait of order 1/√n in mean-service-time units, number waiting of order √n.
- **Conditional waiting-time — VERIFIED.** Given W > 0, the conditional wait for M/M/n is exponential with rate proportional to β√n.

### A3. Whitt (1993), "Approximations for the GI/G/m queue" — PARTIALLY VERIFIED (equation-number correction)

- **Exact source:** W. Whitt, _Production and Operations Management_ 2(2):114–161 (1993), DOI 10.1111/j.1937-5956.1993.tb00094.x.
- **(a) The α(β/z) error — VERIFIED via Whitt (2004), p. 934, verbatim:** "In formula (3.2) there the Halfin-Whitt delay-probability approximation for GI/M/n/∞ is given as α(β/z) instead of α(β/√z)." Whitt (2004) adds that "the error in the asymptotic-delay-probability limit in Halfin and Whitt (1981) was perpetuated in Whitt (1993)".
- **(b) "Eq. 2.24" — CORRECTION NEEDED.** The mixture form (atom at 0 of mass 1 − P(W>0) plus a conditional exponential of mean E[W]/P(W>0)) is labelled "Equation 2.24" by the Queueing ToolPak's own documentation ("Equation 2.24 is used for QTPGGS_Wq"), not confirmed as Whitt's numbering.
- **(c) Accuracy anchor — VERIFIED.** Whitt (2004) p. 934: for Poisson arrivals "it is well known that the approximation for PW = PB performs quite well; e.g., see Table 13 of Whitt (1993)", using "exact results from the tables in Seelen, Tijms and van Hoorn (1985)."

### A4. Gamarnik & Goldberg (2013) — VERIFIED

- **Exact source:** _Annals of Applied Probability_ 23(6):2382–2419 (2013), DOI 10.1214/12-AAP905.
- **Main result — VERIFIED verbatim (abstract):** "We prove that under minor technical conditions the associated sequence of steady-state queue length distributions, normalized by n^(1/2), is tight."
- The correct steady-state analogue supporting "number waiting is O(√n), wait O(1/√n)" with general service.

### A5. Abate, Choudhury & Whitt (1995, I; 1996, II) — VERIFIED

- **Exact sources:** _Operations Research_ 43(5):885–901 (1995), DOI 10.1287/opre.43.5.885; _Operations Research_ 44(5):758–763 (1996), DOI 10.1287/opre.44.5.758.
- **(a) Percentile form — VERIFIED.** P(W>x) ~ α e^(−ηx) inverts to w_p ≈ (1/η) ln(α/(1−p)). Whitt's survey: the wait, sojourn time and workload "are often well approximated by an exponential asymptote for 80th percentiles or above." Paper II sharpens to "remarkably accurate at the 90th percentile and beyond."
- **(b) Service distributions — VERIFIED NOT log-normal.** Evaluations use phase-type / BMAP/GI/1, gamma, hyperexponential — transform-tractable families, consistent with the MGF requirement.
- **(c) Paper II relation — VERIFIED verbatim:** "We show that the three asymptotic decay rates coincide and that the three asymptotic constants are simply related." α_T = α_W · E[e^(ηV)]. Illustrative: η = 0.11159727, E e^(ηV) = 1.13873, α_W = 0.65738, α_T = 0.74867, α_L = 0.57261.
- **MGF requirement — VERIFIED.** The asymptote needs a finite service MGF near η (Cramér/Lundberg root condition). Log-normal violates this: its MGF diverges for all positive arguments. The method does not apply to log-normal service.

### A6. Subexponential M/G/1 tail (Pakes–Veraverbeke) — VERIFIED; log-normal departure point NUANCED

- **Result — VERIFIED.** For M/G/1 with subexponential integrated (stationary-excess) service tail:
  P(W > x) ~ (ρ/(1−ρ)) · (1/E[S]) ∫_x^∞ P(S>u) du.
  Attributions: A. G. Pakes, _J. Appl. Probab._ 12:555–564 (1975); P. Embrechts & N. Veraverbeke, _Insurance: Mathematics and Economics_ 1:55–72 (1982). Textbook: Foss, Korshunov & Zachary, _An Introduction to Heavy-Tailed and Subexponential Distributions_ (Springer, 2nd ed. 2013) — apparatus Ch. 3, queueing application Ch. 5. Zachary (2004), _Queueing Systems_ 46:9–14, gives a short proof.
- **Log-normal departure point — studies exist, specific σ numbers NOT located.** Olvera-Cravioto & Glynn (arXiv:1009.5327) identify distinct "heavy traffic", "heavy tail" and a third region; Blanchet, Glynn & Olvera-Cravioto (arXiv:1009.5426); Abate, Choudhury & Whitt (1994), _Queueing Systems_ 16:311–338; Asmussen, Binswanger & Højgaard (2000). ACW (1994) explicitly warns that "asymptotic approximations with these long-tail service-time distributions can be remarkably inaccurate for typical x values of interest."
- **No published number states the quantile (as a function of σ ≈ 0.5–0.8, p99/p50 of 3.3–6) at which the log-normal M/G/1 waiting-time tail departs from exponential-like behaviour.**

### A7. Whitt (1992) and Whitt (2004) Table 13 — VERIFIED

- **Exact source:** W. Whitt, "Understanding the efficiency of multi-server service systems," _Management Science_ 38(5):708–723 (1992).
- **Verbatim (abstract):** "In a multi-server queue with unlimited waiting space, the appropriate server utilization typically increases as the number of servers (and the arrival rate) increases. We explain this economy of scale and give a rough quantitative characterization." Develops "simple approximations for the mean steady-state waiting time and the full steady-state waiting-time distribution", using "an infinite-server approximation for the probability of delay and a single-server approximation for the conditional waiting-time distribution given that waiting occurs."
- **Guardrail — VERIFIED verbatim (Whitt 2004, p. 923):** α "provides a good approximation for the actual M/M/n/∞ delay probability for all n provided that ρ is not too small (e.g., when the actual delay probability is greater than or equal to 0.10; see Table 13 in Whitt 1993)."

### A8. Aldous (1987) and closed-population stability — VERIFIED

- **Exact source:** D. J. Aldous, _IEEE Transactions on Information Theory_ 33(2):219–223 (1987).
- **Verbatim (abstract):** "A mathematical model with several idealizations (discrete time slots, infinite users, no deletions) is shown to be unstable in that the asymptotic rate of successful transmissions is zero, however small the arrival rate."
- The full instability conjecture for all backoff protocols at any positive rate remains open in general; proven for λ ≥ 0.42 by Goldberg et al., _SICOMP_ 2004.
- **Closed-population references:** Kleinrock & Lam, _IEEE Trans. Communications_ (1975); Metcalfe & Boggs, _CACM_ 19(7):395–404 (1976). Finite-population models where backoff bounds offered load.

### A9. Google SRE book and AWS retry quota — VERIFIED (with chapter correction)

- **Retry budget — Chapter 21 "Handling Overload", NOT Chapter 22.** Verbatim: "we implement a per-request retry budget of up to three attempts"; "we implement a per-client retry budget. Each client keeps track of the ratio of requests that correspond to retries. A request will only be retried as long as this ratio is below 10%." Chapter 22 "Addressing Cascading Failures" holds the server-wide guidance ("only allow 60 retries per minute in a process") and the 4³ = 64× amplification example.
- **AWS SDK retry quota — VERIFIED.** "Standard mode includes a retry quota, a token bucket that deducts tokens for each retry and replenishes tokens when requests succeed. When the available tokens are exhausted, the SDK returns the error without retrying." Go SDK v2 constants: DefaultRetryRateTokens = 500, DefaultRetryCost = 5, DefaultRetryTimeoutCost = 10.

### B1–B4. Production circuit breakers — ALL VERIFIED

| Library                              | Window                                                             | Minimum-volume guard                         | Other defaults                                                                                               |
| ------------------------------------ | ------------------------------------------------------------------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Hystrix**                          | rolling TIME, `metrics.rollingStats.timeInMilliseconds` = 10000 ms | `circuitBreaker.requestVolumeThreshold` = 20 | `errorThresholdPercentage` = 50, `sleepWindowInMilliseconds` = 5000                                          |
| **Resilience4j** v2.2.0              | COUNT_BASED (default) or TIME_BASED, `slidingWindowSize` = 100     | `minimumNumberOfCalls` = 100                 | `failureRateThreshold` = 50%, `waitDurationInOpenState` = 60 s, `permittedNumberOfCallsInHalfOpenState` = 10 |
| **Envoy** (api-v3 outlier detection) | `interval` = 10000 ms                                              | `success_rate_request_volume` = 100          | `consecutive_5xx` = 5                                                                                        |
| **Polly** v8                         | rolling TIME, `SamplingDuration` = 30 s                            | `MinimumThroughput` = 100 (≥ 2)              | `FailureRatio` = 0.1, `BreakDuration` = 5 s                                                                  |

**Rationales, verbatim from official docs:**

- Hystrix Javadoc: "Minimum number of requests in the metricsRollingStatisticalWindowInMilliseconds() that must exist before the HystrixCircuitBreaker will trip. If below this number the circuit will not trip regardless of error percentage."
- Resilience4j: "The failure rate and slow call rate can only be calculated, if a minimum number of calls were recorded... If only 9 calls have been evaluated the CircuitBreaker will not trip open even if all 9 calls have failed."
- Envoy: "The minimum number of total requests that must be collected in one interval... If the volume is lower than this setting, outlier detection via success rate statistics is not performed for that host."
- Polly: "The circuit will break if, within any time-slice of duration SamplingDuration, the proportion of actions resulting in a handled exception exceeds FailureRatio, provided also that the number of actions through the circuit in the time-slice is at least MinimumThroughput." And: it "imposes a minimumThroughput before acting, such that the circuit reacts only when statistically significant, and does not trip in 'slow' periods."

**Synthesis:** every production breaker examined carries BOTH an evaluation window AND a minimum-volume guard. This directly supports (a) a window is an irreducible input to any derived open fraction, and (b) low-traffic breakers produce noisy trip decisions, which the guards exist specifically to suppress.

### C1. Queueing/Markov analysis of the breaker open fraction — COULD NOT VERIFY ANY EXISTS

- **Finding:** no published, peer-reviewed work derives the steady-state fraction of time a software circuit breaker is OPEN as a closed-form function of failure probability p and configuration (window N, threshold, open duration, probes) via binomial-within-window sampling plus renewal-reward / alternating-renewal reasoning.
- **Closest prior art:** Mendonça, Aderaldo, Cámara & Garlan, "Model-Based Analysis of Microservice Resiliency Patterns", ICSA 2020. Verbatim: "we use the PRISM probabilistic model checker to analyze the behavior of the Retry and Circuit Breaker resiliency patterns as continuous-time Markov chains." But it (i) uses CTMC model checking, not closed form; (ii) computes Expected Total Time and Expected Contention Time, NOT the open-state fraction; (iii) drives failure by a target-service availability rate and models the threshold as consecutive failures (MAX_ERR = 2), not a proportion of N in a sliding window; (iv) performs no renewal-reward duty-cycle derivation.
- **Excluded after checking:** Habibi et al. (metastable failures via CTMC) and arXiv:2510.03551 — queues, timeouts, retry/orbit metastability, no breaker state machine. Montesi & Weber (arXiv:1609.05830, 2016) and ACM SAC 2018 — programming-pattern/language-design (Jolie), no probabilistic analysis. Nygard, _Release It!_ (2007; 2nd ed. 2018) — confirmed as the pattern's origin, qualitative only. A Shopify engineering blog computes a deterministic OPEN↔HALF-OPEN flip-flop but assumes p = 1, not binomial p per request, and is not peer-reviewed.
- **Note:** the task's listed co-author "João Aparecido" is not an author of the ICSA 2020 paper; the correct co-authors are Aderaldo, Cámara and Garlan.

## Claims that must be CORRECTED or WITHDRAWN

1. **"Reed (2009) shows the wait is O(1/√n) in the QED regime" — WITHDRAW.** Re-cite to Halfin & Whitt (1981) Prop. 2.1 and Gamarnik & Goldberg (2013).
2. **"Whitt (1993) Eq. 2.24" — CLARIFY.** That is the Queueing ToolPak's label. Attribute to Whitt (1993, §2/§3.2) via the QTP reference.
3. **Whitt (1993) formula (3.2) — KNOWN ERROR.** α(β/z) should be α(β/√z), per Whitt (2004, p. 934). Any implementation must apply the correction.
4. **Google SRE "Chapter 22" for the 3-attempt / 10%-ratio budgets — CORRECT to Chapter 21.**
5. **Attributing log-normal examples to ACW (1995/1996) — WITHDRAW.** They use phase-type/BMAP/gamma/hyperexponential; log-normal violates the MGF condition.
6. **Any claim of a published closed-form breaker open-fraction result — WITHDRAW.** None exists; present as novel with ICSA 2020 as closest prior art.
7. **Any claim that Aldous (1987) proves instability for ALL backoff protocols at ANY rate — SOFTEN.** Proven for the infinite-population binary-exponential model; general conjecture proven only for λ ≥ 0.42.

## Items needing a primary-source check before printing

- Per-cell numeric error envelopes in Whitt (1993) Table 13 vs Seelen–Tijms–van Hoorn (1985).
- The exact theorem number of Veraverbeke's theorem in Foss–Korshunov–Zachary (2013) Ch. 5.
- Exact equation labels in Halfin & Whitt (1981) and ACW II (1996) primaries.

## Recommendations

1. Re-cite the O(1/√n) claim to Halfin & Whitt (1981, Prop. 2.1) + Gamarnik & Goldberg (2013); retain Reed for process-level limits only.
2. Insert the α(β/√z) correction wherever Whitt (1993) formula (3.2) is used, citing Whitt (2004, p. 934). Unit-test any solver path derived from it.
3. Relabel "Whitt (1993) Eq. 2.24" as the Queueing ToolPak reference, or verify in the primary.
4. Fix the SRE chapter attribution.
5. State the log-normal caveat explicitly: the ACW exponential-tail method needs a finite service MGF near η and does not apply to log-normal. Use the subexponential Pakes–Veraverbeke asymptotic instead, and note that no σ-indexed departure quantile is published.
6. Frame C1 as an original contribution with ICSA 2020 as closest prior art; soften the Aldous generality claim.
7. Obtain the paywalled primaries before final publication to lock theorem/equation/table numbers.
8. Pin exact library versions for the circuit-breaker defaults — they are version-specific.

## Caveats

- Halfin & Whitt (1981), Whitt (1993) and ACW II (1996) primary PDFs are paywalled; key claims were confirmed via authoritative citing primaries (Whitt 2004; Janssen–van Leeuwaarden arXiv:1706.09440; INFORMS abstracts; Whitt's Columbia preprints) rather than original page images.
- The Foss–Korshunov–Zachary theorem number is stated from the book's known structure, not a fetched page.
- The C1 negative result is bounded by search coverage; multiple phrasings ("Markov", "renewal", "queueing model", "open probability", "duty cycle") returned only physical-breaker reliability papers, programming-pattern papers, blogs and a patent.
- Circuit-breaker defaults are version-specific; values are from the official docs at time of verification.
