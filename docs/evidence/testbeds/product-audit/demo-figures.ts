// Reads the figures that the demo's own telemetry gives for each service: the rate, the error
// share, and the p50 and p99 of the span duration, from the collector's span metrics in
// Prometheus. These are the dashboard figures that O2 compares with the board.
//
//   pnpm exec tsx docs/evidence/testbeds/product-audit/demo-figures.ts [window] [span kind]
//
// `window` is a Prometheus range, 10m by default. `span kind` is SERVER by default, and CONSUMER
// gives the Kafka consumers. A duration is the whole span, with the time that the service waited
// on its own calls, so it compares with the latency of a node on the board, not with a service
// time. The quantiles come from histogram buckets, so they are only as fine as the buckets, which
// the first line prints.

const PROMETHEUS_QUERY_URL = "http://localhost:9090/api/v1/query";

interface VectorSample {
  metric: Record<string, string>;
  value: [number, string];
}

interface QueryResponse {
  status: string;
  data?: { result: VectorSample[] };
  error?: string;
}

const query = async (promql: string): Promise<VectorSample[]> => {
  const response = await fetch(
    `${PROMETHEUS_QUERY_URL}?${new URLSearchParams({ query: promql }).toString()}`,
  );
  const body = (await response.json()) as QueryResponse;
  if (body.status !== "success" || !body.data) {
    throw new Error(`${promql}: ${body.error ?? body.status}`);
  }
  return body.data.result;
};

const byService = (samples: readonly VectorSample[]): Map<string, number> =>
  new Map(
    samples.map((sample) => [sample.metric["service_name"] ?? "(none)", Number(sample.value[1])]),
  );

const milliseconds = (value: number | undefined): string =>
  value === undefined || Number.isNaN(value) ? "—" : `${value.toFixed(1)} ms`;

const main = async (): Promise<void> => {
  const [window = "10m", spanKind = "SERVER"] = process.argv.slice(2);
  const kind = `span_kind="SPAN_KIND_${spanKind}"`;
  const calls = `traces_span_metrics_calls_total{${kind}}`;
  const failedCalls = `traces_span_metrics_calls_total{${kind},status_code="STATUS_CODE_ERROR"}`;
  const buckets = `traces_span_metrics_duration_milliseconds_bucket{${kind}}`;

  const [bounds, rates, errors, p50s, p99s] = await Promise.all([
    query(`group by (le) (${buckets})`),
    query(`sum by (service_name) (rate(${calls}[${window}]))`),
    query(`sum by (service_name) (rate(${failedCalls}[${window}]))`),
    query(`histogram_quantile(0.5, sum by (service_name, le) (rate(${buckets}[${window}])))`),
    query(`histogram_quantile(0.99, sum by (service_name, le) (rate(${buckets}[${window}])))`),
  ]);

  const boundList = bounds
    .map((sample) => sample.metric["le"] ?? "")
    .filter((bound) => bound !== "+Inf")
    .map(Number)
    .sort((left, right) => left - right);
  console.log(`bucket bounds (ms): ${boundList.join(", ")}`);
  console.log(`${spanKind} spans over the last ${window}, from Prometheus:`);

  const errorRates = byService(errors);
  const p50ByService = byService(p50s);
  const p99ByService = byService(p99s);
  [...byService(rates)]
    .sort(([, left], [, right]) => right - left)
    .forEach(([service, rate]) => {
      const errorShare = rate > 0 ? (errorRates.get(service) ?? 0) / rate : 0;
      console.log(
        `  ${service.padEnd(18)} ${rate.toFixed(3).padStart(8)} /s  errors ${(errorShare * 100).toFixed(1).padStart(5)}%  p50 ${milliseconds(p50ByService.get(service)).padStart(9)}  p99 ${milliseconds(p99ByService.get(service)).padStart(9)}`,
      );
    });
};

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
