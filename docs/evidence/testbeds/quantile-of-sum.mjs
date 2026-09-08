// Quantile of the SUM (wait + service) against the multiplicative mean factor,
// both checked against a virtual-clock M/G/c.  Measurement only.
const MEAN = 10;
let seed = 991;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());

const erlangB = (c, a) => {
  let b = 1;
  for (let n = 1; n <= c; n++) b = (a * b) / (n + a * b);
  return b;
};
const erlangC = (c, rho) => {
  const B = erlangB(c, c * rho);
  return B / (1 - rho * (1 - B));
};
const Z99 = 2.3263478740408408;
// Acklam, enough digits for this
const zq = (p) => {
  const a = [
      -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2,
      -3.066479806614716e1, 2.506628277459239,
    ],
    b = [
      -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1,
      -1.328068155288572e1,
    ],
    c2 = [
      -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734,
      4.374664141464968, 2.938163982698783,
    ],
    d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const PL = 0.02425;
  if (p < PL) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (
      (((((c2[0] * q + c2[1]) * q + c2[2]) * q + c2[3]) * q + c2[4]) * q + c2[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (p > 1 - PL) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return (
      -(((((c2[0] * q + c2[1]) * q + c2[2]) * q + c2[3]) * q + c2[4]) * q + c2[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  const q = p - 0.5,
    r = q * q;
  return (
    ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
    (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
  );
};

const lognormal = (ratio) => {
  const s = Math.log(ratio) / Z99;
  const mu = Math.log(MEAN) - (s * s) / 2;
  return { draw: () => Math.exp(mu + s * gauss()), sigma: s, cs2: Math.exp(s * s) - 1 };
};

const sim = (c, rho, service, n = 300_000) => {
  const lambda = (rho * c) / MEAN;
  const freeAt = new Float64Array(c);
  const lat = new Float64Array(n);
  let clock = 0;
  for (let i = 0; i < n; i++) {
    clock += -Math.log(1 - rnd()) / lambda;
    let e = 0;
    for (let s = 1; s < c; s++) if (freeAt[s] < freeAt[e]) e = s;
    const start = Math.max(clock, freeAt[e]);
    const d = service();
    freeAt[e] = start + d;
    lat[i] = start - clock + d;
  }
  const w = lat.slice(Math.floor(n * 0.1)).sort();
  return { p50: w[Math.floor(w.length * 0.5)], p99: w[Math.floor(w.length * 0.99)] };
};

// today: one mean factor on both quantiles
const multiplicative = (c, rho, cs2) => {
  const C = erlangC(c, rho);
  return 1 + ((C / (c * (1 - rho))) * (1 + cs2)) / 2;
};

// proposed: moment-match the SUM and read each quantile off it
const sumQuantile = (c, rho, cs2, meanS, q) => {
  const C = erlangC(c, rho);
  const V = (1 + cs2) / 2;
  const condMean = (meanS / (c * (1 - rho))) * V; // the exponential arm's mean
  const meanW = C * condMean;
  const varW = condMean * condMean * C * (2 - C);
  const varS = meanS * meanS * cs2;
  const meanT = meanW + meanS,
    varT = varW + varS;
  if (meanT <= 0) return 0;
  const s = Math.sqrt(Math.log(1 + varT / (meanT * meanT)));
  return Math.exp(Math.log(meanT) - (s * s) / 2 + s * zq(q));
};

const CASES = [];
for (const ratio of [1.5, 3.75, 6.93, 20])
  for (const c of [1, 4, 15, 36, 100])
    for (const rho of [0.5, 0.7, 0.9, 0.95]) CASES.push({ ratio, c, rho });
console.log("ratio    c    rho | track |    sim |  today |   err |    sum |   err");
const tally = { today: [], sum: [] };
const byShape = new Map();
for (const { ratio, c, rho } of CASES) {
  const svc = lognormal(ratio);
  const modelCs2 = Math.max(svc.cs2, 1); // the floor `serviceTimeVariability` applies
  const base = sim(c, 0.01, svc.draw, 60_000);
  const run = sim(c, rho, svc.draw);
  const meanS = MEAN;
  for (const [label, q, b, r] of [
    ["p50", 0.5, base.p50, run.p50],
    ["p99", 0.99, base.p99, run.p99],
  ]) {
    const today = b * multiplicative(c, rho, modelCs2);
    const proposed =
      (sumQuantile(c, rho, modelCs2, meanS, q) / sumQuantile(c, 0.0001, modelCs2, meanS, q)) * b;
    const eT = (today / r - 1) * 100,
      eS = (proposed / r - 1) * 100;
    tally.today.push(Math.abs(eT));
    tally.sum.push(Math.abs(eS));
    const key = `${String(ratio)} (Cs2=${svc.cs2.toFixed(2)}${svc.cs2 < 1 ? ", floored to 1" : ""})`;
    if (!byShape.has(key)) byShape.set(key, { today: [], sum: [] });
    byShape.get(key).today.push(Math.abs(eT));
    byShape.get(key).sum.push(Math.abs(eS));
    if (false)
      console.log(
        `${String(ratio).padStart(5)} ${String(c).padStart(4)} ${String(rho).padStart(6)} | ${label}  | ${r.toFixed(2).padStart(6)} | ${today.toFixed(2).padStart(6)} | ${eT.toFixed(1).padStart(5)}% | ${proposed.toFixed(2).padStart(6)} | ${eS.toFixed(1).padStart(5)}%`,
      );
  }
}
const stat = (xs) =>
  `mean ${(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1)}%  worst ${Math.max(...xs).toFixed(1)}%`;
console.log("\nby service shape — mean |error| across c and rho, both tracks");
for (const [k, v] of byShape)
  console.log(`  p99/p50 ${k.padEnd(30)} today ${stat(v.today).padEnd(28)} sum ${stat(v.sum)}`);
console.log(
  `\nover ${String(tally.today.length)} readings — today: ${stat(tally.today)}   |   sum: ${stat(tally.sum)}`,
);
