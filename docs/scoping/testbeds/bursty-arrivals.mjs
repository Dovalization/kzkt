// Does real traffic degrade earlier than M/M/c says? The saturation testbed
// used Poisson arrivals, which is the friendliest case a queue ever sees.
// Same rig, same slots, three arrival processes.
const SERVICE_MS = 10;

const run = async (slots, rho, requests, arrival) => {
  const capacity = slots / (SERVICE_MS / 1000);
  const lambda = rho * capacity;
  const waiting = [];
  let busy = 0;
  const latencies = [];
  const release = () => {
    busy -= 1;
    const next = waiting.shift();
    if (next) next();
  };
  const acquire = () =>
    new Promise((resolve) => {
      if (busy < slots) {
        busy += 1;
        resolve();
      } else
        waiting.push(() => {
          busy += 1;
          resolve();
        });
    });
  const serve = async () => {
    const start = performance.now();
    await acquire();
    await new Promise((r) => setTimeout(r, SERVICE_MS));
    latencies.push(performance.now() - start);
    release();
  };

  const live = [];
  for (let i = 0; i < requests; i += 1) {
    live.push(serve());
    await new Promise((r) => setTimeout(r, arrival(lambda)));
  }
  await Promise.all(live);
  latencies.sort((a, b) => a - b);
  return {
    p50: latencies[Math.floor(latencies.length * 0.5)] / SERVICE_MS,
    p99: latencies[Math.floor(latencies.length * 0.99)] / SERVICE_MS,
  };
};

// Poisson: exponential gaps, the textbook case.
const poisson = (lambda) => (-Math.log(1 - Math.random()) / lambda) * 1000;
// Bursty: same MEAN rate, arrivals clumped. A coin-flip picks a tight burst or
// a long gap, which is what a real minute of traffic looks like.
const bursty = (lambda) => {
  const mean = 1000 / lambda;
  return Math.random() < 0.8 ? mean * 0.15 : mean * 4.4;
};

const factorial = (n) => (n <= 1 ? 1 : n * factorial(n - 1));
const erlangC = (c, rho) => {
  const a = c * rho;
  const sum = Array.from({ length: c }, (_, k) => a ** k / factorial(k)).reduce((l, r) => l + r, 0);
  const last = (a ** c / factorial(c)) * (1 / (1 - rho));
  return 1 + last / (sum + last) / (c * (1 - rho));
};

console.log("slots  rho   poisson_p99  bursty_p99   M/M/c   model 1/(1-rho)");
for (const slots of [16, 36]) {
  for (const rho of [0.5, 0.7, 0.8]) {
    const p = await run(slots, rho, 4000, poisson);
    const b = await run(slots, rho, 4000, bursty);
    console.log(
      `${String(slots).padStart(5)} ${rho.toFixed(2)}  ${p.p99.toFixed(2).padStart(10)}  ${b.p99.toFixed(2).padStart(10)}  ${erlangC(slots, rho).toFixed(2).padStart(6)}  ${(1 / (1 - rho)).toFixed(2).padStart(6)}`,
    );
  }
}
