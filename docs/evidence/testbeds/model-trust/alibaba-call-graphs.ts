// Three questions put to the production call graphs of Alibaba. Nothing asserts.
//
//   BASE=https://aliopentrace.oss-cn-beijing.aliyuncs.com/v2022MicroservicesTraces/CallGraph
//   curl -sL -o CallGraph_0.tar.gz "$BASE/CallGraph_0.tar.gz" && tar -xzf CallGraph_0.tar.gz
//   LC_ALL=C sort -t, -k2,2 -S 3G -T . CallGraph_0.csv -o CallGraph_0.by-trace.csv
//   pnpm exec tsx docs/evidence/testbeds/model-trust/alibaba-call-graphs.ts CallGraph_0.by-trace.csv
//
// `scope-model-trust.md` holds the results, and `scope-alibaba-traces.md` §1 describes the data.
// A1 how often a caller makes a call on only a share of its requests (T1, T4); A2 how often a
// caller makes its calls in sequence (T5); A3 how much the work of one request agrees between a
// caller and the service that it calls (T6).
//
// The columns: timestamp, traceid, service, rpc_id, rpctype, um, uminstanceid, interface, dm,
// dminstanceid, rt. `um` calls `dm`. `rpc_id` places the call in its trace: the parent of 0.1.2
// is 0.1. `rt` and `timestamp` are whole milliseconds.
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";

interface Call {
  timestampMs: number;
  rpcId: string;
  rpcType: string;
  caller: string;
  callee: string;
  calleeInterface: string;
  responseMs: number;
}

/** Which end of the call `timestamp` records. Pass 1 decides it from the data. */
type TimestampEnd = "start" | "end";

const RPC_ID = /^\d+(\.\d+)*$/;
const UNKNOWN = new Set(["UNKNOW", "UNKNOWN", "", "(?)"]);
/**
 * Shorter calls are too close to the 1 ms step of the data to say whether two overlap. A2 gives
 * each cut-off, so a reader can see how much the answer depends on it.
 */
const SHORTEST_TIMED_CALLS_MS = [2, 5, 10] as const;
const OVERLAP_MS = 1;
const FEWEST_REQUESTS = 30;
const FEWEST_SAMPLES = 50;
const TRACES_FOR_PASS_1 = 200_000;

const path = process.argv[2];
if (path === undefined) throw new Error("usage: alibaba-call-graphs.ts <calls sorted by trace>");

const parseCall = (line: string): Call | undefined => {
  const columns = line.split(",");
  if (columns.length !== 11) return undefined;
  const [timestamp, , , rpcId, rpcType, caller, , calleeInterface, callee, , response] = columns;
  if (rpcId === undefined || !RPC_ID.test(rpcId)) return undefined;
  const timestampMs = Number(timestamp);
  const responseMs = Number(response);
  if (!Number.isFinite(timestampMs) || !Number.isFinite(responseMs) || responseMs < 0)
    return undefined;
  return {
    timestampMs,
    rpcId,
    rpcType: rpcType ?? "",
    caller: caller ?? "",
    callee: callee ?? "",
    calleeInterface: calleeInterface ?? "",
    responseMs,
  };
};

const parentOf = (rpcId: string): string => rpcId.slice(0, Math.max(0, rpcId.lastIndexOf(".")));

const interval = (call: Call, end: TimestampEnd): readonly [number, number] =>
  end === "start"
    ? [call.timestampMs, call.timestampMs + call.responseMs]
    : [call.timestampMs - call.responseMs, call.timestampMs];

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

const isKnown = (service: string): boolean => !UNKNOWN.has(service);

interface Trace {
  calls: Map<string, Call>;
  /** Synchronous calls below each call, by the rpc_id of the parent. */
  children: Map<string, Call[]>;
  duplicates: number;
}

const toTrace = (rows: readonly Call[]): Trace => {
  const calls = new Map<string, Call>();
  rows.forEach((row) => {
    if (!calls.has(row.rpcId)) calls.set(row.rpcId, row);
  });
  const children = new Map<string, Call[]>();
  calls.forEach((call) => {
    const parent = calls.get(parentOf(call.rpcId));
    // A message to a queue does not hold its caller, so it is not a call that the caller waits on.
    if (!parent || call.rpcType === "mq" || call.caller !== parent.callee) return;
    children.set(parent.rpcId, [...(children.get(parent.rpcId) ?? []), call]);
  });
  return { calls, children, duplicates: rows.length - calls.size };
};

/** Each trace in the file, in one pass. The file must be sorted by trace. */
async function* traces(limit: number): AsyncGenerator<Trace> {
  const lines = createInterface({ input: createReadStream(path ?? ""), crlfDelay: Infinity });
  const state: { traceId: string; rows: Call[]; count: number } = {
    traceId: "",
    rows: [],
    count: 0,
  };
  for await (const line of lines) {
    const traceId = line.split(",", 2)[1] ?? "";
    if (traceId === "traceid") continue;
    if (traceId !== state.traceId && state.rows.length > 0) {
      yield toTrace(state.rows);
      state.count += 1;
      state.rows = [];
      if (state.count >= limit) return;
    }
    state.traceId = traceId;
    const call = parseCall(line);
    if (call) state.rows.push(call);
  }
  if (state.rows.length > 0) yield toTrace(state.rows);
}

// ── Pass 1: which end of a call the timestamp records ───────────────────────────────────────

const containment = { start: 0, end: 0, checked: 0 };
for await (const trace of traces(TRACES_FOR_PASS_1)) {
  trace.children.forEach((children, parentId) => {
    const parent = trace.calls.get(parentId);
    if (!parent) return;
    children
      .filter((child) => child.responseMs >= 1)
      .forEach((child) => {
        containment.checked += 1;
        (["start", "end"] as const).forEach((end) => {
          const [parentStart, parentEnd] = interval(parent, end);
          const [childStart, childEnd] = interval(child, end);
          if (childStart >= parentStart - OVERLAP_MS && childEnd <= parentEnd + OVERLAP_MS)
            containment[end] += 1;
        });
      });
  });
}
const timestampEnd: TimestampEnd = containment.start >= containment.end ? "start" : "end";
const share = (part: number, whole: number): string =>
  `${((part / Math.max(1, whole)) * 100).toFixed(1)}%`;
console.log(
  `Pass 1, ${String(TRACES_FOR_PASS_1)} traces: a child call lies inside its parent call`,
);
console.log(`  if the timestamp is the start: ${share(containment.start, containment.checked)}`);
console.log(`  if the timestamp is the end:   ${share(containment.end, containment.checked)}`);
console.log(`  so the timestamp is read as the ${timestampEnd} of the call.\n`);

// ── Pass 2 ──────────────────────────────────────────────────────────────────────────────────

const counts = { traces: 0, calls: 0, duplicates: 0 };
/** Requests into a service on one interface. */
const requestsByEntry = new Map<string, number>();
/** For an entry and a target: the requests that call the target, and the calls. */
const edges = new Map<string, { callers: number; calls: number }>();
const toOrder = () => ({
  sequence: 0,
  parallel: 0,
  mixed: 0,
  ratioTotal: 0,
  repeatedSequence: 0,
  repeatedParallel: 0,
  repeatedMixed: 0,
});
const orderByCutOff = new Map(SHORTEST_TIMED_CALLS_MS.map((cutOff) => [cutOff, toOrder()]));
/** Two calls in the same request that make no call of their own, so each own work is its rt. */
const siblings = {
  sameTarget: {
    left: [] as number[],
    leftGroup: [] as number[],
    right: [] as number[],
    rightGroup: [] as number[],
  },
  otherTarget: {
    left: [] as number[],
    leftGroup: [] as number[],
    right: [] as number[],
    rightGroup: [] as number[],
  },
};

// The own work of a caller and of one service that it called, in the same request.
const groupIds = new Map<string, number>();
const groupOf = (key: string): number => {
  const known = groupIds.get(key);
  if (known !== undefined) return known;
  groupIds.set(key, groupIds.size);
  return groupIds.size - 1;
};
const pairs = {
  parentGroup: [] as number[],
  parentMs: [] as number[],
  childGroup: [] as number[],
  childMs: [] as number[],
  childType: [] as string[],
};
const samplesByGroup = new Map<number, number[]>();

const ownWorkMs = (trace: Trace, call: Call): number => {
  const parentInterval = interval(call, timestampEnd);
  const children = (trace.children.get(call.rpcId) ?? []).map(
    (child): readonly [number, number] => {
      const [start, end] = interval(child, timestampEnd);
      return [Math.max(start, parentInterval[0]), Math.min(end, parentInterval[1])];
    },
  );
  return Math.max(0, call.responseMs - unionLength(children.filter(([start, end]) => end > start)));
};

for await (const trace of traces(Infinity)) {
  counts.traces += 1;
  counts.calls += trace.calls.size;
  counts.duplicates += trace.duplicates;

  trace.calls.forEach((call) => {
    if (!isKnown(call.callee) || call.rpcType === "mq") return;
    const entry = `${call.callee}|${call.calleeInterface}`;
    requestsByEntry.set(entry, (requestsByEntry.get(entry) ?? 0) + 1);
    const children = (trace.children.get(call.rpcId) ?? []).filter((child) =>
      isKnown(child.callee),
    );

    // A1
    const callsByTarget = new Map<string, number>();
    children.forEach((child) =>
      callsByTarget.set(child.callee, (callsByTarget.get(child.callee) ?? 0) + 1),
    );
    callsByTarget.forEach((calls, target) => {
      const key = `${entry}>${target}`;
      const edge = edges.get(key) ?? { callers: 0, calls: 0 };
      edge.callers += 1;
      edge.calls += calls;
      edges.set(key, edge);
    });

    // A2
    orderByCutOff.forEach((order, cutOff) => {
      if (children.length < 2 || !children.every((child) => child.responseMs >= cutOff)) return;
      const intervals = children.map((child) => interval(child, timestampEnd));
      const overlapping = intervals.flatMap((left, leftIndex) =>
        intervals
          .slice(leftIndex + 1)
          .map((right) => Math.min(left[1], right[1]) - Math.max(left[0], right[0]) > OVERLAP_MS),
      );
      const kind = overlapping.every((isOverlap) => !isOverlap)
        ? "sequence"
        : overlapping.every(Boolean)
          ? "parallel"
          : "mixed";
      order[kind] += 1;
      order.ratioTotal +=
        unionLength(intervals) / intervals.reduce((sum, [start, end]) => sum + end - start, 0);
      const isRepeated = new Set(children.map((child) => child.callee)).size === 1;
      if (isRepeated && kind === "sequence") order.repeatedSequence += 1;
      if (isRepeated && kind === "parallel") order.repeatedParallel += 1;
      if (isRepeated && kind === "mixed") order.repeatedMixed += 1;
    });

    // A3, the clean measure: leaf calls of one request, in pairs.
    const leaves = children
      .filter((child) => !trace.children.has(child.rpcId))
      .sort((left, right) => (left.rpcId < right.rpcId ? -1 : 1));
    leaves.slice(1).forEach((right, index) => {
      const left = leaves[index];
      if (!left) return;
      const bucket = left.callee === right.callee ? siblings.sameTarget : siblings.otherTarget;
      bucket.left.push(left.responseMs);
      bucket.leftGroup.push(groupOf(`${left.callee}|${left.calleeInterface}`));
      bucket.right.push(right.responseMs);
      bucket.rightGroup.push(groupOf(`${right.callee}|${right.calleeInterface}`));
    });

    // A3
    const parentGroup = groupOf(entry);
    const parentMs = ownWorkMs(trace, call);
    const groupSamples = samplesByGroup.get(parentGroup) ?? [];
    groupSamples.push(parentMs);
    samplesByGroup.set(parentGroup, groupSamples);
    children.forEach((child) => {
      pairs.parentGroup.push(parentGroup);
      pairs.parentMs.push(parentMs);
      pairs.childGroup.push(groupOf(`${child.callee}|${child.calleeInterface}`));
      pairs.childMs.push(ownWorkMs(trace, child));
      pairs.childType.push(child.rpcType);
    });
  });
}

console.log(
  `Pass 2: ${String(counts.traces)} traces, ${String(counts.calls)} calls, ${String(counts.duplicates)} duplicate rows left out.\n`,
);

// ── A1 ──────────────────────────────────────────────────────────────────────────────────────

const qualified = [...edges].flatMap(([key, edge]) => {
  const requests = requestsByEntry.get(key.slice(0, key.indexOf(">"))) ?? 0;
  return requests >= FEWEST_REQUESTS
    ? [{ requests, ...edge, probability: edge.callers / requests }]
    : [];
});
const bands: [string, (probability: number) => boolean][] = [
  ["each request (99% or more)", (probability) => probability >= 0.99],
  ["most requests (50% to 99%)", (probability) => probability >= 0.5 && probability < 0.99],
  ["some requests (10% to 50%)", (probability) => probability >= 0.1 && probability < 0.5],
  ["few requests (under 10%)", (probability) => probability < 0.1],
];
const totalCalls = qualified.reduce((sum, edge) => sum + edge.calls, 0);
console.log(
  `A1. A caller calls a target on what share of its requests? ${String(qualified.length)} caller-target pairs,`,
);
console.log(`    each with ${String(FEWEST_REQUESTS)} requests or more into the caller.\n`);
console.log("    the target is called on        share of pairs   share of calls");
bands.forEach(([label, isIn]) => {
  const inBand = qualified.filter((edge) => isIn(edge.probability));
  console.log(
    `    ${label.padEnd(30)} ${share(inBand.length, qualified.length).padStart(14)} ${share(
      inBand.reduce((sum, edge) => sum + edge.calls, 0),
      totalCalls,
    ).padStart(16)}`,
  );
});
const belowOne = qualified.filter((edge) => edge.calls / edge.requests < 1);
const severalPerCaller = qualified.filter((edge) => edge.calls / edge.callers > 1.05);
console.log(
  `\n    The import would write a fan-out below 1 on ${share(belowOne.length, qualified.length)} of the pairs.`,
);
console.log(
  `    A request that calls the target calls it more than once on ${share(severalPerCaller.length, qualified.length)} of the pairs.\n`,
);

// ── A2 ──────────────────────────────────────────────────────────────────────────────────────

console.log("A2. A request that makes two calls or more: in sequence, or at the same time?");
console.log(
  `    Two calls overlap when they share more than ${String(OVERLAP_MS)} ms. Each call must be as long as the cut-off.\n`,
);
console.log(
  "    cut-off  requests  in sequence  at the same time  some of each  union/sum  one target: in sequence, at the same time",
);
orderByCutOff.forEach((order, cutOff) => {
  const timed = order.sequence + order.parallel + order.mixed;
  const repeated = order.repeatedSequence + order.repeatedParallel + order.repeatedMixed;
  console.log(
    `    ${`${String(cutOff)} ms`.padStart(7)} ${String(timed).padStart(9)} ${share(order.sequence, timed).padStart(12)} ${share(order.parallel, timed).padStart(17)} ${share(order.mixed, timed).padStart(13)} ${(order.ratioTotal / Math.max(1, timed)).toFixed(2).padStart(10)}  ${share(order.repeatedSequence, repeated)}, ${share(order.repeatedParallel, repeated)} of ${String(repeated)}`,
  );
});
console.log("");

// ── A3 ──────────────────────────────────────────────────────────────────────────────────────

/** Acklam's inverse of the normal distribution. Enough digits for a rank. */
const inverseNormal = (probability: number): number => {
  const a = [
    -39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716,
    2.506628277459239,
  ];
  const b = [
    -54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972,
    -13.28068155288572,
  ];
  const c = [
    -0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734,
    4.374664141464968, 2.938163982698783,
  ];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const at = (values: readonly number[], index: number): number => values[index] ?? 0;
  const tail = (q: number): number =>
    (((((at(c, 0) * q + at(c, 1)) * q + at(c, 2)) * q + at(c, 3)) * q + at(c, 4)) * q + at(c, 5)) /
    ((((at(d, 0) * q + at(d, 1)) * q + at(d, 2)) * q + at(d, 3)) * q + 1);
  if (probability < 0.02425) return tail(Math.sqrt(-2 * Math.log(probability)));
  if (probability > 1 - 0.02425) return -tail(Math.sqrt(-2 * Math.log(1 - probability)));
  const q = probability - 0.5;
  const r = q * q;
  return (
    ((((((at(a, 0) * r + at(a, 1)) * r + at(a, 2)) * r + at(a, 3)) * r + at(a, 4)) * r + at(a, 5)) *
      q) /
    (((((at(b, 0) * r + at(b, 1)) * r + at(b, 2)) * r + at(b, 3)) * r + at(b, 4)) * r + 1)
  );
};

// The child groups need their own samples too: each child is also a request into its service.
const sorted = new Map(
  [...samplesByGroup]
    .filter(([, samples]) => samples.length >= FEWEST_SAMPLES)
    .map(([group, samples]) => [group, Float64Array.from(samples).sort()]),
);
/** The normal score of a value in its group, from its mid-rank. Ties share one score. */
const score = (group: number, value: number): number | undefined => {
  const samples = sorted.get(group);
  if (!samples) return undefined;
  const firstAbove = (bound: (sample: number) => boolean): number => {
    const range = { low: 0, high: samples.length };
    while (range.low < range.high) {
      const middle = (range.low + range.high) >> 1;
      if (bound(samples[middle] ?? 0)) range.high = middle;
      else range.low = middle + 1;
    }
    return range.low;
  };
  const below = firstAbove((sample) => sample >= value);
  const upTo = firstAbove((sample) => sample > value);
  return inverseNormal(((below + upTo) / 2 + 0.5) / (samples.length + 1));
};

const correlation = (left: readonly number[], right: readonly number[]): number => {
  const count = left.length;
  const meanLeft = left.reduce((sum, value) => sum + value, 0) / count;
  const meanRight = right.reduce((sum, value) => sum + value, 0) / count;
  const sums = left.reduce(
    (state, value, index) => {
      const deltaLeft = value - meanLeft;
      const deltaRight = (right[index] ?? 0) - meanRight;
      return {
        product: state.product + deltaLeft * deltaRight,
        left: state.left + deltaLeft ** 2,
        right: state.right + deltaRight ** 2,
      };
    },
    { product: 0, left: 0, right: 0 },
  );
  return sums.product / Math.sqrt(sums.left * sums.right);
};

const scored = {
  all: { parent: [] as number[], child: [] as number[] },
  byType: new Map<string, { parent: number[]; child: number[] }>(),
};
pairs.parentGroup.forEach((parentGroup, index) => {
  const parentScore = score(parentGroup, pairs.parentMs[index] ?? 0);
  const childScore = score(pairs.childGroup[index] ?? -1, pairs.childMs[index] ?? 0);
  if (parentScore === undefined || childScore === undefined) return;
  scored.all.parent.push(parentScore);
  scored.all.child.push(childScore);
  const type = pairs.childType[index] ?? "";
  const byType = scored.byType.get(type) ?? { parent: [], child: [] };
  byType.parent.push(parentScore);
  byType.child.push(childScore);
  scored.byType.set(type, byType);
});

// A baseline: the same scores, paired at random. It must be close to zero.
const seed = { value: 20261206 };
const random = (): number => {
  seed.value = (seed.value + 0x6d2b79f5) | 0;
  const drafted = Math.imul(seed.value ^ (seed.value >>> 15), 1 | seed.value);
  const mixed = (drafted + Math.imul(drafted ^ (drafted >>> 7), 61 | drafted)) ^ drafted;
  return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
};
const shuffled = [...scored.all.child];
shuffled.forEach((_, index) => {
  const other = Math.floor(random() * (index + 1));
  const kept = shuffled[index] ?? 0;
  shuffled[index] = shuffled[other] ?? 0;
  shuffled[other] = kept;
});

console.log(
  `A3. Is a request that is slow at a caller also slow at the service that it calls? The own work`,
);
console.log(
  `    of each, as a normal score in its own service and interface (${String(FEWEST_SAMPLES)} samples or more).\n`,
);
console.log(
  `    caller and callee, each pair:  ${correlation(scored.all.parent, scored.all.child).toFixed(2)}   (${String(scored.all.parent.length)} pairs)`,
);
[...scored.byType]
  .sort((left, right) => right[1].parent.length - left[1].parent.length)
  .forEach(([type, values]) => {
    if (values.parent.length < 1000) return;
    console.log(
      `    the callee is ${`${type}:`.padEnd(17)} ${correlation(values.parent, values.child).toFixed(2)}   (${String(values.parent.length)} pairs)`,
    );
  });
console.log(
  `    the same scores, paired at random: ${correlation(scored.all.parent, shuffled).toFixed(2)}`,
);

console.log(
  "\n    The caller's own work is its rt less the time of its calls. An error in the time of a call",
);
console.log(
  "    moves the two own works apart, so the figures above lean negative. Two leaf calls of one",
);
console.log("    request have no such link: the own work of each is its rt.\n");
(["sameTarget", "otherTarget"] as const).forEach((kind) => {
  const bucket = siblings[kind];
  const left: number[] = [];
  const right: number[] = [];
  bucket.left.forEach((value, index) => {
    const leftScore = score(bucket.leftGroup[index] ?? -1, value);
    const rightScore = score(bucket.rightGroup[index] ?? -1, bucket.right[index] ?? 0);
    if (leftScore === undefined || rightScore === undefined) return;
    left.push(leftScore);
    right.push(rightScore);
  });
  const label =
    kind === "sameTarget" ? "two leaf calls to one target:   " : "two leaf calls to two targets:  ";
  console.log(
    `    ${label} ${correlation(left, right).toFixed(2)}   (${String(left.length)} pairs)`,
  );
});
