// M/G/c on a virtual clock, because real timers cannot do this.
//
// `saturation.mjs` drove arrivals with setTimeout, which clamps at ~1ms — so at
// c=36 and rho=0.9 it asked for a 0.3ms gap, got 1ms, and measured a system at
// roughly rho=0.3 while printing 0.9. Only its c=1 rows were honest, which is
// exactly why those matched theory and the wide ones looked flat.
//
// This is a measurement instrument, not a proposal. CLAUDE.md rules out
// discrete-event simulation for the SOLVER; validating a closed form against
// one is how the closed form gets checked.
const MEAN_MS = 10;

const gaussian = () =>
  Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
const lognormalWithRatio = (p99OverP50) => {
  const sigma = Math.log(p99OverP50) / 2.326;
  const mu = Math.log(MEAN_MS) - sigma ** 2 / 2; // scaled so the MEAN is MEAN_MS
  return () => Math.exp(mu + sigma * gaussian());
};

const SERVICE = {
  deterministic: () => MEAN_MS,
  "lognormal p99/p50=3.75": lognormalWithRatio(3.75),
  "exponential (CV=1)": () => -Math.log(1 - Math.random()) * MEAN_MS,
  "lognormal p99/p50=20": lognormalWithRatio(20),
};

const simulate = (slots, rho, service, requests = 300_000) => {
  const lambda = (rho * slots) / MEAN_MS; // arrivals per ms
  const freeAt = new Float64Array(slots);
  const latencies = new Float64Array(requests);
  let clock = 0;
  for (let i = 0; i < requests; i += 1) {
    clock += -Math.log(1 - Math.random()) / lambda;
    let earliest = 0;
    for (let s = 1; s < slots; s += 1) if (freeAt[s] < freeAt[earliest]) earliest = s;
    const start = Math.max(clock, freeAt[earliest]);
    const duration = service();
    freeAt[earliest] = start + duration;
    latencies[i] = start - clock + duration;
  }
  const warm = latencies.slice(Math.floor(requests * 0.1)).sort();
  return {
    p50: warm[Math.floor(warm.length * 0.5)],
    p99: warm[Math.floor(warm.length * 0.99)],
  };
};

const RHOS = [0.5, 0.7, 0.8, 0.9];
for (const slots of [1, 36]) {
  console.log(`\n── c=${slots} — p99 inflation over an unloaded queue ──`);
  console.log(`service                   ${RHOS.map((r) => `ρ=${r}`.padStart(7)).join("  ")}`);
  for (const [name, service] of Object.entries(SERVICE)) {
    const base = simulate(slots, 0.01, service, 60_000).p99;
    const cells = RHOS.map((rho) =>
      (simulate(slots, rho, service).p99 / base).toFixed(2).padStart(7),
    );
    console.log(`${name.padEnd(24)}  ${cells.join("  ")}`);
  }
  console.log(
    `${"model 1/(1−ρ)".padEnd(24)}  ${RHOS.map((r) => (1 / (1 - r)).toFixed(2).padStart(7)).join("  ")}`,
  );
}
