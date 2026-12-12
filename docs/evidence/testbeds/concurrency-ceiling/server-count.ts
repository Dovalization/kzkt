// How many servers the congestion formula counts for each shipped component, from the median
// service time and from the mean. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/concurrency-ceiling/server-count.ts
//
// A component serves its rate when each server is busy, so the count that agrees with the rate is
// `rate × mean service time`. The solver counts `rate × p50`. The last column is the share of
// the declared rate that the counted servers can serve. A component that declares
// `parallelServers` keeps its count.
import { COMPONENT_REGISTRY } from "kzkt/registry/loader";

const Z99 = 2.3263478740408408;

console.log(
  "component                declared   from the p50   from the mean   rate of the counted servers",
);
[...COMPONENT_REGISTRY.values()].forEach((component) => {
  const { replicaCapacityRps, serviceTimeMs, parallelServers } = component.baseline ?? {};
  if (replicaCapacityRps === undefined || serviceTimeMs === undefined) return;
  const sigma =
    serviceTimeMs.p99 > serviceTimeMs.p50
      ? Math.log(serviceTimeMs.p99 / serviceTimeMs.p50) / Z99
      : 0;
  const meanMs = serviceTimeMs.p50 * Math.exp(sigma ** 2 / 2);
  const fromMedian = (replicaCapacityRps * serviceTimeMs.p50) / 1000;
  const fromMean = (replicaCapacityRps * meanMs) / 1000;
  const counted = Math.max(1, Math.round(parallelServers ?? fromMedian));
  console.log(
    `${component.id.padEnd(24)} ${String(parallelServers ?? "-").padStart(8)}   ${fromMedian.toFixed(1).padStart(12)}   ${fromMean.toFixed(1).padStart(13)}   ${parallelServers === undefined ? `${((counted / fromMean) * 100).toFixed(0)}%`.padStart(27) : "-".padStart(27)}`,
  );
});
