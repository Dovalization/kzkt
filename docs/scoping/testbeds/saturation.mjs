// A real bounded-concurrency server: `c` slots, each held for `serviceMs`.
// Poisson arrivals at a rate set as a fraction of the true capacity c/serviceMs,
// so rho is KNOWN rather than inferred — which is what both production-data
// attempts could not do.
const SERVICE_MS = 10;

const run = async (slots, rho, requests) => {
  const capacity = slots / (SERVICE_MS / 1000); // rps the server can serve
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
      } else {
        waiting.push(() => {
          busy += 1;
          resolve();
        });
      }
    });

  const serve = async (arrivedAt) => {
    await acquire();
    await new Promise((r) => setTimeout(r, SERVICE_MS));
    release();
    latencies.push(performance.now() - arrivedAt);
  };

  const inFlight = [];
  let clock = performance.now();
  for (let i = 0; i < requests; i += 1) {
    // Exponential inter-arrival, so arrivals are Poisson.
    clock += (-Math.log(1 - Math.random()) / lambda) * 1000;
    const wait = clock - performance.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    inFlight.push(serve(performance.now()));
  }
  await Promise.all(inFlight);

  latencies.sort((a, b) => a - b);
  const at = (q) => latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * q))];
  return { p50: at(0.5), p99: at(0.99) };
};

const mmc = (c, rho) => {
  const a = c * rho;
  let t = 0,
    term = 1;
  for (let k = 0; k < c; k += 1) {
    t += term;
    term = (term * a) / (k + 1);
  }
  const last = term / (1 - rho);
  return 1 + last / (t + last) / (c * (1 - rho));
};

console.log("service time 10ms, Poisson arrivals, rho set as a fraction of c/serviceMs\n");
console.log("slots   rho    p50/S   p99/S   1/(1-rho)   M/M/c");
for (const slots of [1, 4, 16]) {
  for (const rho of [0.5, 0.7, 0.9]) {
    const { p50, p99 } = await run(slots, rho, 4000);
    console.log(
      `${String(slots).padStart(5)} ${rho.toFixed(2).padStart(5)} ` +
        `${(p50 / SERVICE_MS).toFixed(2).padStart(8)} ${(p99 / SERVICE_MS).toFixed(2).padStart(7)} ` +
        `${(1 / (1 - rho)).toFixed(2).padStart(11)} ${mmc(slots, rho).toFixed(2).padStart(7)}`,
    );
  }
}
