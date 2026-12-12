// Seven probes on the trace fixture of the OpenTelemetry demo. Each prints what the spans show
// beside what the import or the board says. Nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/model-trust/trace-probes.ts
//
// `scope-model-trust.md` holds the results. P1 how a caller composes its calls; P2 the calls of
// each route; P3 three ways to compose, from the same inputs; P4 how wide each observed median
// is; P5 the service time for each span and for each request; P6 a dead service that few
// requests call; P7 the board beside the observed median, for two ways to write a rare call.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

import { z } from "zod";

import { importTraces } from "kzkt/design/otel-import/import-traces";
import { buildObservedServiceTimes } from "kzkt/design/otel-import/timing";
import { parseSpans } from "kzkt/design/otel-import/trace";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";

import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

const FIXTURE = "tests/journeys/fixtures/otel-demo-traces.jsonl.gz";
const text = gunzipSync(readFileSync(FIXTURE)).toString();

// ── The spans, with the times in nanoseconds ────────────────────────────────────────────────

const Attribute = z.object({
  key: z.string(),
  value: z.looseObject({ stringValue: z.string().optional() }),
});
const Batch = z.object({
  resourceSpans: z.array(
    z.object({
      resource: z.object({ attributes: z.array(Attribute).optional() }).optional(),
      scopeSpans: z
        .array(
          z.object({
            spans: z
              .array(
                z.object({
                  spanId: z.string(),
                  parentSpanId: z.string().optional(),
                  name: z.string().optional(),
                  kind: z.union([z.string(), z.number()]).optional(),
                  startTimeUnixNano: z.string(),
                  endTimeUnixNano: z.string(),
                  attributes: z.array(Attribute).optional(),
                }),
              )
              .optional(),
          }),
        )
        .optional(),
    }),
  ),
});

type Kind = "server" | "client" | "producer" | "other";
const KINDS: Record<string, Kind> = {
  "2": "server",
  "3": "client",
  "4": "producer",
  SPAN_KIND_SERVER: "server",
  SPAN_KIND_CLIENT: "client",
  SPAN_KIND_PRODUCER: "producer",
};

interface Span {
  id: string;
  parent: string | undefined;
  service: string;
  kind: Kind;
  route: string;
  startMs: number;
  endMs: number;
  attributes: Record<string, string>;
}

const toAttributes = (
  attributes: readonly z.infer<typeof Attribute>[] | undefined,
): Record<string, string> =>
  Object.fromEntries(
    (attributes ?? []).flatMap((attribute) =>
      attribute.value.stringValue === undefined
        ? []
        : [[attribute.key, attribute.value.stringValue]],
    ),
  );

const rawSpans = text
  .split("\n")
  .filter((line) => line.trim() !== "")
  .flatMap((line) => Batch.parse(JSON.parse(line)).resourceSpans)
  .flatMap((resource) => {
    const service = toAttributes(resource.resource?.attributes)["service.name"];
    return service === undefined
      ? []
      : (resource.scopeSpans ?? []).flatMap((scope) =>
          (scope.spans ?? []).map((span) => ({ service, span })),
        );
  });
const origin = rawSpans.reduce(
  (least, { span }) =>
    BigInt(span.startTimeUnixNano) < least ? BigInt(span.startTimeUnixNano) : least,
  BigInt(rawSpans[0]?.span.startTimeUnixNano ?? "0"),
);
const spans: Span[] = rawSpans.map(({ service, span }) => {
  const attributes = toAttributes(span.attributes);
  return {
    id: span.spanId,
    parent:
      span.parentSpanId === undefined || span.parentSpanId === "" ? undefined : span.parentSpanId,
    service,
    kind: KINDS[String(span.kind)] ?? "other",
    route:
      attributes["http.route"] ??
      attributes["http.target"] ??
      attributes["rpc.method"] ??
      span.name ??
      "",
    startMs: Number(BigInt(span.startTimeUnixNano) - origin) / 1e6,
    endMs: Number(BigInt(span.endTimeUnixNano) - origin) / 1e6,
    attributes,
  };
});

const byId = new Map(spans.map((span) => [span.id, span]));
const childrenOf = new Map<string, Span[]>();
spans.forEach((span) => {
  if (span.parent !== undefined)
    childrenOf.set(span.parent, [...(childrenOf.get(span.parent) ?? []), span]);
});

// ── Requests: an entry span of a service, with the calls that the service made below it ─────

interface Call {
  target: string;
  durationMs: number;
  startMs: number;
  endMs: number;
}
interface Request {
  route: string;
  durationMs: number;
  calls: Call[];
  /** The time that the calls cover, with a time that two calls share counted one time. */
  unionMs: number;
  sumMs: number;
  longestMs: number;
  /** The time that no call covers: the own work of the service for this request. */
  ownMs: number;
}

const unionLength = (intervals: readonly (readonly [number, number])[]): number =>
  [...intervals]
    .sort((left, right) => left[0] - right[0])
    .reduce(
      (state, [start, end]) =>
        end <= state.coveredTo
          ? state
          : { total: state.total + end - Math.max(start, state.coveredTo), coveredTo: end },
      { total: 0, coveredTo: -Infinity },
    ).total;

const callTarget = (call: Span): string =>
  (childrenOf.get(call.id) ?? []).find((child) => child.service !== call.service)?.service ??
  call.attributes["db.system"] ??
  call.attributes["rpc.service"] ??
  call.attributes["server.address"] ??
  "?";

const callsBelow = (entry: Span): Span[] =>
  (childrenOf.get(entry.id) ?? [])
    .filter((child) => child.service === entry.service)
    .flatMap((child) =>
      child.kind === "client" || child.kind === "producer" ? [child] : callsBelow(child),
    );

const requestsByService = new Map<string, Request[]>();
spans
  .filter((span) => span.kind === "server" && byId.get(span.parent ?? "")?.service !== span.service)
  .forEach((entry) => {
    const calls = callsBelow(entry).map((call) => ({
      target: callTarget(call),
      durationMs: call.endMs - call.startMs,
      startMs: call.startMs,
      endMs: call.endMs,
    }));
    const durationMs = entry.endMs - entry.startMs;
    const unionMs = unionLength(calls.map((call) => [call.startMs, call.endMs] as const));
    requestsByService.set(entry.service, [
      ...(requestsByService.get(entry.service) ?? []),
      {
        route: entry.route,
        durationMs,
        calls,
        unionMs,
        sumMs: calls.reduce((sum, call) => sum + call.durationMs, 0),
        longestMs: Math.max(0, ...calls.map((call) => call.durationMs)),
        ownMs: Math.max(0, durationMs - unionMs),
      },
    ]);
  });

const quantile = (values: readonly number[], probability: number): number =>
  [...values].sort((left, right) => left - right)[
    Math.min(values.length - 1, Math.floor(values.length * probability))
  ] ?? 0;
const median = (values: readonly number[]): number => quantile(values, 0.5);

/** mulberry32, seeded: each run prints the same figures. */
const seedState = { value: 20261206 };
const random = (): number => {
  seedState.value = (seedState.value + 0x6d2b79f5) | 0;
  const drafted = Math.imul(seedState.value ^ (seedState.value >>> 15), 1 | seedState.value);
  const mixed = (drafted + Math.imul(drafted ^ (drafted >>> 7), 61 | drafted)) ^ drafted;
  return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
};
const pick = <Value>(pool: readonly Value[]): Value => {
  const picked = pool[Math.floor(random() * pool.length)];
  if (picked === undefined) throw new Error("an empty pool");
  return picked;
};
const pad = (value: string | number, width: number): string => String(value).padStart(width);

// ── P1 ──────────────────────────────────────────────────────────────────────────────────────

console.log("P1. How a caller composes its calls. One row for each service that makes a call.");
console.log(
  "    union/sum is 1.00 when the calls run one after the other, and less when they overlap.\n",
);
console.log(
  "    service          requests  no call  median ms  own work ms  union/sum  own+sum  own+longest",
);
requestsByService.forEach((requests, service) => {
  if (!requests.some((request) => request.calls.length > 0)) return;
  const several = requests.filter((request) => request.calls.length >= 2);
  const overlap =
    several.length === 0
      ? "n/a"
      : (
          several.reduce((sum, request) => sum + request.unionMs, 0) /
          several.reduce((sum, request) => sum + request.sumMs, 0)
        ).toFixed(2);
  const noCall = requests.filter((request) => request.calls.length === 0).length / requests.length;
  console.log(
    `    ${service.padEnd(16)} ${pad(requests.length, 8)} ${pad(`${String(Math.round(noCall * 100))}%`, 8)} ${pad(median(requests.map((request) => request.durationMs)).toFixed(2), 10)} ${pad(median(requests.map((request) => request.ownMs)).toFixed(2), 12)} ${pad(overlap, 10)} ${pad(median(requests.map((request) => request.ownMs + request.sumMs)).toFixed(2), 8)} ${pad(median(requests.map((request) => request.ownMs + request.longestMs)).toFixed(2), 12)}`,
  );
});

// ── P2 ──────────────────────────────────────────────────────────────────────────────────────

console.log(
  "\nP2. The calls of each route of `frontend`: the share of its requests that call a target,",
);
console.log("    and the calls that such a request makes.\n");
const frontend = requestsByService.get("frontend") ?? [];
const routes = [...new Set(frontend.map((request) => request.route))];
const staticRoutes = routes.filter((route) =>
  frontend
    .filter((request) => request.route === route)
    .every((request) => request.calls.length === 0),
);
console.log(
  `    ${String(frontend.length)} requests on ${String(routes.length)} routes. ${String(staticRoutes.length)} routes make no call.`,
);
routes
  .filter((route) => !staticRoutes.includes(route))
  .forEach((route) => {
    const own = frontend.filter((request) => request.route === route);
    const targets = [
      ...new Set(own.flatMap((request) => request.calls.map((call) => call.target))),
    ];
    const described = targets.map((target) => {
      const callers = own.filter((request) => request.calls.some((call) => call.target === target));
      const calls = own.reduce(
        (sum, request) => sum + request.calls.filter((call) => call.target === target).length,
        0,
      );
      return `${target} ${(callers.length / own.length).toFixed(2)} x${(calls / callers.length).toFixed(1)}`;
    });
    console.log(
      `    ${route.padEnd(34)} ${pad(own.length, 2)} requests, median ${pad(median(own.map((request) => request.durationMs)).toFixed(1), 5)} ms: ${described.join(", ")}`,
    );
  });

// ── P3 ──────────────────────────────────────────────────────────────────────────────────────

console.log(
  "\nP3. Three ways to compose, each from the same inputs: the own work, the share of the",
);
console.log("    requests that call each target, and the time of each call. 20,000 draws.\n");
console.log(
  "    service          observed p50 / p90    a share, calls added    a share, the longest call",
);
["frontend-proxy", "frontend"].forEach((service) => {
  const requests = requestsByService.get(service) ?? [];
  const targets = [
    ...new Set(requests.flatMap((request) => request.calls.map((call) => call.target))),
  ];
  const draw = (compose: "sum" | "longest"): number => {
    const state = { sumMs: 0, longestMs: 0 };
    targets.forEach((target) => {
      const callers = requests.filter((request) =>
        request.calls.some((call) => call.target === target),
      );
      if (callers.length === 0 || random() >= callers.length / requests.length) return;
      const count = pick(callers).calls.filter((call) => call.target === target).length;
      const durations = callers.flatMap((request) =>
        request.calls.filter((call) => call.target === target).map((call) => call.durationMs),
      );
      Array.from({ length: count }).forEach(() => {
        const durationMs = pick(durations);
        state.sumMs += durationMs;
        state.longestMs = Math.max(state.longestMs, durationMs);
      });
    });
    return pick(requests).ownMs + (compose === "sum" ? state.sumMs : state.longestMs);
  };
  const show = (values: readonly number[]): string =>
    `${quantile(values, 0.5).toFixed(2)} / ${quantile(values, 0.9).toFixed(2)}`;
  const added = Array.from({ length: 20000 }, () => draw("sum"));
  const longest = Array.from({ length: 20000 }, () => draw("longest"));
  console.log(
    `    ${service.padEnd(16)} ${show(requests.map((request) => request.durationMs)).padEnd(21)} ${show(added).padEnd(23)} ${show(longest)}`,
  );
});

// ── P4 ──────────────────────────────────────────────────────────────────────────────────────

console.log(
  "\nP4. How wide each observed median is: 4,000 resamples of the requests, 90% interval.\n",
);
requestsByService.forEach((requests, service) => {
  const durations = requests.map((request) => request.durationMs);
  const observed = median(durations);
  if (observed === 0) return;
  const medians = Array.from({ length: 4000 }, () => median(durations.map(() => pick(durations))));
  const low = quantile(medians, 0.05);
  const high = quantile(medians, 0.95);
  console.log(
    `    ${service.padEnd(16)} ${pad(durations.length, 3)} requests  median ${pad(observed.toFixed(2), 6)} ms  from ${pad(low.toFixed(2), 6)} to ${pad(high.toFixed(2), 6)} ms  (${String(Math.round((low / observed - 1) * 100))}% to +${String(Math.round((high / observed - 1) * 100))}%)`,
  );
});

// ── P5 ──────────────────────────────────────────────────────────────────────────────────────

console.log(
  "\nP5. The service time. The import takes one sample for each span. A request can have",
);
console.log("    more than one span, and its own work is the sum of them.\n");
console.log(
  "    service          import p50 ms (samples)   own work of a request, p50 ms (requests)",
);
buildObservedServiceTimes(parseSpans(text)).forEach((timing) => {
  const requests = requestsByService.get(timing.serviceName) ?? [];
  if (requests.length === 0 || timing.serviceTimeP50Ms === 0) return;
  console.log(
    `    ${timing.serviceName.padEnd(16)} ${pad(timing.serviceTimeP50Ms, 13)} (${pad(timing.requestCount, 3)})      ${pad(median(requests.map((request) => request.ownMs)).toPrecision(3), 22)} (${pad(requests.length, 3)})`,
  );
});

// ── P6 and P7 ───────────────────────────────────────────────────────────────────────────────

const baseComponents = buildComponentRegistry();
const appServer = baseComponents.get("app-server");
if (!appServer) throw new Error("the registry has no app-server");
const components: ReadonlyMap<string, ComponentDefinition> = new Map([
  ...baseComponents,
  [
    "probe.dead",
    { ...appServer, id: "probe.dead", baseline: { ...appServer.baseline, baseErrorRate: 1 } },
  ],
]);

const idState = { next: 0 };
const imported = importTraces(
  () => {
    idState.next += 1;
    return `n${String(idState.next)}`;
  },
  text,
  baseComponents,
);
if (!imported.workload) throw new Error("the import gave no workload");
const workload = imported.workload;

/** A call that only a share of the requests makes, written as a share and not as a fan-out below 1. */
const withShares = (design: Design): Design => ({
  ...design,
  edges: design.edges.map((edge) => {
    const fanout =
      typeof edge.fanout === "number" ? edge.fanout : edge.fanout.byRequestClass["default"];
    if (typeof fanout !== "number" || fanout >= 1 || edge.mode !== "sync") return edge;
    return {
      ...edge,
      fanout: { byRequestClass: { default: 1 } },
      share: { byRequestClass: { default: fanout } },
    };
  }),
});
const withDead = (design: Design, label: string): Design => ({
  ...design,
  nodes: design.nodes.map((node) =>
    node.label === label ? { ...node, component: "probe.dead" } : node,
  ),
});
const solved = (design: Design) =>
  solve({ design, workload, registryVersion: "probe" }, { components }).nodes;
const stateOf = (design: Design, label: string) =>
  solved(design)[design.nodes.find((node) => node.label === label)?.id ?? ""];

const callers = frontend.filter((request) =>
  request.calls.some((call) => call.target === "recommendation"),
);
console.log(
  `\nP6. \`recommendation\` fails each request. ${String(callers.length)} of ${String(frontend.length)} requests of \`frontend\` call it (${((callers.length / frontend.length) * 100).toFixed(1)}%).\n`,
);
const encodings: [string, Design][] = [
  ["as the import writes it", imported.design],
  ["the calls as a share", withShares(imported.design)],
];
encodings.forEach(([name, design]) => {
  const dead = withDead(design, "recommendation");
  const errorsOf = (label: string): string =>
    pad(((stateOf(dead, label)?.errorRate ?? 0) * 100).toFixed(2), 6);
  console.log(
    `    ${name.padEnd(24)} errors of frontend ${errorsOf("frontend")}%   errors of frontend-proxy ${errorsOf("frontend-proxy")}%`,
  );
});

console.log(
  "\nP7. The median of the board beside the observed median, where the two rates agree.\n",
);
console.log("    node              observed ms   as the import writes it   the calls as a share");
const shared = withShares(imported.design);
imported.design.nodes.forEach((node) => {
  const observed = node.observed;
  const label = node.label ?? node.id;
  const asImported = stateOf(imported.design, label);
  const asShares = stateOf(shared, label);
  if (
    !asImported ||
    !asShares ||
    observed?.rps === undefined ||
    observed.latencyP50Ms === undefined
  )
    return;
  if (Math.abs(asImported.offeredRps / observed.rps - 1) > 0.05) return;
  const cell = (boardMs: number): string => {
    const rounded = Math.round((boardMs / (observed.latencyP50Ms ?? 1) - 1) * 100);
    return `${pad(boardMs.toPrecision(3), 6)} (${rounded > 0 ? "+" : ""}${String(rounded)}%)`;
  };
  console.log(
    `    ${label.padEnd(16)} ${pad(observed.latencyP50Ms, 12)}   ${cell(asImported.latencyP50Ms).padEnd(23)}   ${cell(asShares.latencyP50Ms)}`,
  );
});
