import { NumericValue, Provenance } from "kzkt/primitives";
import { z } from "zod";

export const RequestClass = z.object({
  id: z.string(),
  label: z.string(),

  /**
   * Where this request class ENTERS the graph — any node, not just the front door.
   */
  entryNodeId: z.string(),

  /**
   * A share of `rps` (scales with the traffic slider) or an absolute rate
   * (independent of it). User read/write splits are shares; batch is absolute.
   */
  traffic: z.union([z.object({ share: z.number() }), z.object({ rps: NumericValue })]),

  /**
   * What this request class does to the data, for the archetypes whose behaviour
   * depends on it.
   *
   * A closed pair, unlike `id`, and deliberately: this is not a label, it is
   * the discriminator a cache reads to decide whether it can absorb a request
   * at all. `"batch"` or `"analytics"` are not missing values — they describe
   * where traffic comes from, which `source` and `rate` already say.
   */
  kind: z.enum(["read", "write"]).optional(),

  /**
   * How big one request of this request class is.
   *
   * Read by the language layer only.
   */
  payloadBytes: NumericValue.optional(),
  /** Legend colour on the canvas. */
  color: z.string().optional(),
});
export type RequestClass = z.infer<typeof RequestClass>;
/** Resolved — `kind` is optional on the request class and absent means read. */
export type RequestClassKind = NonNullable<RequestClass["kind"]>;

export const WorkloadInput = z.object({
  rps: NumericValue,

  requestClasses: z.array(RequestClass),

  profiles: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        rps: NumericValue,
        /**
         * Every key optional EXCEPT `id`, because an override has to name what
         * it overrides.
         */
        requestClasses: z.array(RequestClass.partial().required({ id: true })).optional(),
      }),
    )
    .optional(),

  /** What `rps` rests on, when an import wrote it. The solver never reads it. */
  provenance: Provenance.optional(),
});
export type WorkloadInput = z.infer<typeof WorkloadInput>;

export interface RequestClassEntryRate {
  requestClassId: string;
  label: string;
  /** The node this request class enters at. */
  source: string;
  rps: number;
  /**
   * Whether the traffic slider moves this request class. A share does, an absolute
   * rate does not — which the breakdown has to show, or a user watching one
   * number hold still while the others climb will read it as a bug.
   */
  scalesWithTraffic: boolean;
  /** Absent means read, the same default `toRequestClassKinds` applies. */
  kind: RequestClassKind;
}

/**
 * What each request class contributes at its entry point, at a given slider position.
 *
 * The share-versus-absolute rule lives here rather than inside the solver
 * because the reading above the canvas states the same numbers the solver
 * injects. Two copies of this would drift the moment either grew a case, and
 * the symptom would be a breakdown that does not add up to the total beside it.
 */
export function toRequestClassEntryRates(
  workload: WorkloadInput,
  trafficFactor = 1,
): readonly RequestClassEntryRate[] {
  return workload.requestClasses.map((requestClass: RequestClass) => {
    const { traffic: rate } = requestClass;
    const scalesWithTraffic = "share" in rate;

    return {
      requestClassId: requestClass.id,
      label: requestClass.label,
      source: requestClass.entryNodeId,
      rps: scalesWithTraffic ? workload.rps * rate.share * trafficFactor : rate.rps,
      scalesWithTraffic,
      kind: requestClass.kind ?? "read",
    };
  });
}

/**
 * Every declared request class's resolved kind — the one place absent-means-read is
 * decided, so the solver and the rule matcher cannot disagree about it.
 */
export const toRequestClassKinds = (
  workload: WorkloadInput,
): ReadonlyMap<string, RequestClassKind> =>
  new Map(workload.requestClasses.map((each) => [each.id, each.kind ?? "read"]));

/**
 * The same map, minus the request classes that carry nothing.
 */
export const toActiveRequestClassKinds = (
  workload: WorkloadInput,
): ReadonlyMap<string, RequestClassKind> =>
  new Map(
    workload.requestClasses
      .filter((each) => ("share" in each.traffic ? each.traffic.share : each.traffic.rps) > 0)
      .map((each) => [each.id, each.kind ?? "read"]),
  );

/**
 * The request classes a cache cannot absorb. Empty for every workload authored before
 * `kind` existed, so the model behaves exactly as it did.
 */
export const toWriteRequestClassIds = (workload: WorkloadInput): ReadonlySet<string> =>
  new Set(
    [...toRequestClassKinds(workload)]
      .filter(([, kind]) => kind === "write")
      .map(([requestClassId]) => requestClassId),
  );

/**
 * Where traffic enters the graph — every node some request class names as its source.
 *
 * The starting set for any walk that has to begin at the top rather than
 * anywhere: the critical path is a path FROM somewhere, and "every node with no
 * inbound edge" is a different question with a different answer on a graph that
 * has cycles.
 */
export const toSourceNodeIds = (workload: WorkloadInput): ReadonlySet<string> =>
  new Set(workload.requestClasses.map((each) => each.entryNodeId));

export function buildDefaultWorkload(sourceNodeId: string): WorkloadInput {
  return {
    rps: 2000,
    requestClasses: [
      {
        id: "default",
        label: "User traffic",
        entryNodeId: sourceNodeId,
        traffic: { share: 1 },
      },
    ],
  };
}

/** The workload with no entry for the source of its rate: the rate is then the user's. ADR-040 */
export const withoutRpsSource = (workload: WorkloadInput): WorkloadInput => {
  if (workload.provenance?.rps === undefined) return workload;

  const { provenance, ...unmarked } = workload;
  const kept = Object.entries(provenance).filter(([field]) => field !== "rps");

  return kept.length > 0 ? { ...unmarked, provenance: Object.fromEntries(kept) } : unmarked;
};

/** The workload at a different rate, which the user then chose. */
export const withRps = (workload: WorkloadInput, rps: number): WorkloadInput =>
  rps === workload.rps ? workload : { ...withoutRpsSource(workload), rps };

type ShareRequestClass = RequestClass & { traffic: { share: number } };

const isOnShare = (requestClass: RequestClass): requestClass is ShareRequestClass =>
  "share" in requestClass.traffic;

/**
 * The classes on a share, but the one excepted, scaled to carry `total` between them. Each keeps
 * its ratio to the others. Where all of them carry nothing, they take equal parts.
 */
const scaleShares = (
  requestClasses: readonly RequestClass[],
  total: number,
  exceptId?: string,
): RequestClass[] => {
  const scaled = requestClasses
    .filter(isOnShare)
    .filter((requestClass) => requestClass.id !== exceptId);
  const carried = scaled.reduce((sum, requestClass) => sum + requestClass.traffic.share, 0);

  return requestClasses.map((requestClass) => {
    if (!isOnShare(requestClass) || requestClass.id === exceptId) return requestClass;
    const part = carried > 0 ? requestClass.traffic.share / carried : 1 / scaled.length;
    return { ...requestClass, traffic: { share: part * total } };
  });
};

/** The workload with the classes on a share scaled so that together they are the headline rate. */
export const withSharesFilled = (workload: WorkloadInput): WorkloadInput => ({
  ...workload,
  requestClasses: scaleShares(workload.requestClasses, 1),
});

/**
 * The workload with one class at `share` of the headline rate, and the others on a share taking
 * the rest in the ratio that they have in `start`. A caller that follows typed figures passes the
 * workload from before the first of them, so a figure on the way loses no ratio. A class that is
 * the only one on a share takes all of it.
 */
export const withShare = (start: WorkloadInput, id: string, share: number): WorkloadInput => {
  const shared = start.requestClasses.filter(isOnShare);
  if (!shared.some((requestClass) => requestClass.id === id)) return start;

  const taken = shared.length === 1 ? 1 : Math.min(1, Math.max(0, share));
  return {
    ...start,
    requestClasses: scaleShares(start.requestClasses, 1 - taken, id).map((requestClass) =>
      requestClass.id === id ? { ...requestClass, traffic: { share: taken } } : requestClass,
    ),
  };
};

/**
 * The workload with one class on a fixed rate or back on a share. To a fixed rate it keeps the
 * rate that it has now. To a share it takes the part that a new class takes. The others on a
 * share then fill the headline rate.
 */
export const withTrafficUnit = (
  workload: WorkloadInput,
  id: string,
  unit: "share" | "fixed",
): WorkloadInput => {
  const changed = workload.requestClasses.find((requestClass) => requestClass.id === id);
  if (!changed || isOnShare(changed) === (unit === "share")) return workload;

  if (isOnShare(changed)) {
    const headlineRps = typeof workload.rps === "number" ? workload.rps : 0;
    const rps = Math.round(changed.traffic.share * headlineRps * 100) / 100;
    return withSharesFilled({
      ...workload,
      requestClasses: workload.requestClasses.map((requestClass) =>
        requestClass === changed ? { ...changed, traffic: { rps } } : requestClass,
      ),
    });
  }

  const sharedCount = workload.requestClasses.filter(isOnShare).length;
  const taken = 1 / (sharedCount + 1);
  return {
    ...workload,
    requestClasses: scaleShares(workload.requestClasses, sharedCount * taken).map((requestClass) =>
      requestClass.id === id ? { ...requestClass, traffic: { share: taken } } : requestClass,
    ),
  };
};

/** The workload without one class, and the others on a share filling the headline rate. */
export const withRequestClassRemoved = (workload: WorkloadInput, id: string): WorkloadInput =>
  withSharesFilled({
    ...workload,
    requestClasses: workload.requestClasses.filter((requestClass) => requestClass.id !== id),
  });

const hasSameTraffic = (first: RequestClass, second: RequestClass | undefined): boolean => {
  if (!second) return false;
  if (isOnShare(first) && isOnShare(second)) {
    return Math.abs(first.traffic.share - second.traffic.share) < 1e-9;
  }
  return JSON.stringify(first.traffic) === JSON.stringify(second.traffic);
};

/**
 * The classes of `before`, to reverse a change from `before` to `after` in a workload that holds
 * `current`. A class that is still there keeps its name, its kind and its entry. Where no traffic
 * was changed since, each class has the traffic that it had before. Where some was, a class that
 * comes back takes what it had, and the others on a share fill the rest in the ratio that they
 * have now.
 */
export const buildRestoredRequestClasses = (
  current: readonly RequestClass[],
  before: readonly RequestClass[],
  after: readonly RequestClass[],
): RequestClass[] => {
  const findIn = (classes: readonly RequestClass[], id: string) =>
    classes.find((requestClass) => requestClass.id === id);
  const restored = before.map((wanted) => findIn(current, wanted.id) ?? wanted);
  const isUntouched =
    current.length === after.length &&
    current.every((requestClass) => hasSameTraffic(requestClass, findIn(after, requestClass.id)));
  if (isUntouched) {
    return restored.map((requestClass) => ({
      ...requestClass,
      traffic: findIn(before, requestClass.id)?.traffic ?? requestClass.traffic,
    }));
  }

  const returned = restored.filter((requestClass) => !findIn(current, requestClass.id));
  const returnedShare = returned
    .filter(isOnShare)
    .reduce((sum, requestClass) => sum + requestClass.traffic.share, 0);
  const staying = restored.filter((requestClass) => findIn(current, requestClass.id));
  const scaled = scaleShares(staying, Math.max(0, 1 - returnedShare));
  return restored.map((requestClass) => findIn(scaled, requestClass.id) ?? requestClass);
};

/**
 * The workload with one more class, which takes 1/(n+1) of the headline rate beside the n classes
 * with a share. Each of them keeps its ratio to the others, so the headline rate of shares that
 * filled it does not move (A70). A class with a fixed rate does not change. With no class on a
 * share, the new one takes all of the headline rate.
 */
export const withRequestClassAdded = (
  workload: WorkloadInput,
  added: Omit<RequestClass, "traffic">,
): WorkloadInput => {
  const sharedCount = workload.requestClasses.filter(isOnShare).length;
  const taken = 1 / (sharedCount + 1);
  return {
    ...workload,
    requestClasses: [
      ...scaleShares(workload.requestClasses, sharedCount / (sharedCount + 1)),
      { ...added, traffic: { share: taken } },
    ],
  };
};

/** A workload's read/write split, when its request classes reduce to exactly that. */
export interface SimpleWorkload {
  source: string;
  /** 0 is all reads, 1 is all writes. */
  writeShare: number;
}

const FLOAT_TOLERANCE = 1e-6;

/**
 * Detected from shape rather than carried as its own field on `WorkloadInput` —
 * `requestClasses` stays the one source of truth, so a workload authored by hand as
 * two request classes is exactly as "simple" as one the ratio control itself wrote.
 */
export const toSimpleWorkload = (workload: WorkloadInput): SimpleWorkload | undefined => {
  const { requestClasses: requestClasses } = workload;
  if (requestClasses.length < 1 || requestClasses.length > 2) return undefined;

  const source = requestClasses[0]?.entryNodeId;
  if (
    source === undefined ||
    requestClasses.some((requestClass) => requestClass.entryNodeId !== source)
  ) {
    return undefined;
  }

  // An absolute-rate request class yields nothing, so the count coming out is short —
  // which is how a batch job gets rejected rather than read as a missing half.
  const requestClassShares = requestClasses.flatMap((requestClass) =>
    "share" in requestClass.traffic
      ? [{ kind: requestClass.kind ?? "read", share: requestClass.traffic.share }]
      : [],
  );
  if (requestClassShares.length !== requestClasses.length) return undefined;

  const writes = requestClassShares.filter((each) => each.kind === "write");
  const reads = requestClassShares.filter((each) => each.kind === "read");
  if (writes.length > 1 || reads.length > 1) return undefined;

  const declaredShare = requestClassShares.reduce((sum, each) => sum + each.share, 0);
  if (Math.abs(declaredShare - 1) > FLOAT_TOLERANCE) return undefined;

  return { source, writeShare: writes[0]?.share ?? 0 };
};

/**
 * The two request classes a read/write ratio expands into.
 *
 * Fixed ids rather than minted ones, so moving the slider back and forth is
 * idempotent — `toSimpleWorkload` reads the same pair back out — instead of
 * accumulating a fresh id on every edit the way `buildRequestClassId` does for the
 * full editor.
 */
export const readWriteRequestClassesFrom = (source: string, writeShare: number): RequestClass[] => [
  {
    id: "read",
    label: "Reads",
    entryNodeId: source,
    kind: "read",
    traffic: { share: 1 - writeShare },
  },
  {
    id: "write",
    label: "Writes",
    entryNodeId: source,
    kind: "write",
    traffic: { share: writeShare },
  },
];

const toFreeId = (wanted: string, taken: ReadonlySet<string>): string => {
  if (!taken.has(wanted)) return wanted;
  const free = Array.from(
    { length: taken.size + 1 },
    (_, index) => `${wanted}-${String(index + 2)}`,
  ).find((candidate) => !taken.has(candidate));
  return free ?? wanted;
};

/** Every request class enters at this node, and is otherwise as it was. */
export const withEntryNode = (workload: WorkloadInput, entryNodeId: string): WorkloadInput => ({
  ...workload,
  requestClasses: workload.requestClasses.map((requestClass) => ({
    ...requestClass,
    entryNodeId,
  })),
});

/**
 * The workload with one client's read/write split set, and every other request class as it was.
 *
 * The client's request classes on a share become one read class and one write class, in the place
 * of the first of them, and their two shares add up to what the client's shares did, so the
 * client's rate and every other client's rate do not move. The read is the client's first read
 * class with a new share, and the write its first write class: the id, the name and all else stay,
 * and so does their order, so an edge that names a class still names it. A request class on a
 * fixed rate is not part of the split and stays. A client with no request class on a share sends
 * nothing to split, and the workload comes back unchanged.
 */
export const withClientWriteShare = (
  workload: WorkloadInput,
  clientId: string,
  writeShare: number,
): WorkloadInput => {
  const replaced = workload.requestClasses.filter(
    (requestClass): requestClass is ShareRequestClass =>
      requestClass.entryNodeId === clientId && "share" in requestClass.traffic,
  );
  const isReplaced = new Set<RequestClass>(replaced);
  if (replaced.length === 0) return workload;

  const clientShare = replaced.reduce(
    (total, requestClass) => total + requestClass.traffic.share,
    0,
  );
  const firstRead = replaced.find((requestClass) => (requestClass.kind ?? "read") === "read");
  const firstWrite = replaced.find((requestClass) => requestClass.kind === "write");
  const keptIds = new Set(
    workload.requestClasses
      .filter((requestClass) => !isReplaced.has(requestClass))
      .map((requestClass) => requestClass.id),
  );
  const readId = firstRead?.id ?? toFreeId(`${clientId}-read`, keptIds);
  const writeId = firstWrite?.id ?? toFreeId(`${clientId}-write`, new Set([...keptIds, readId]));
  // Each class keeps all that it has but its entry and its share.
  const read: RequestClass = {
    ...(firstRead ?? { id: readId, label: "Reads", kind: "read" }),
    entryNodeId: clientId,
    traffic: { share: clientShare * (1 - writeShare) },
  };
  const write: RequestClass = {
    ...(firstWrite ?? { id: writeId, label: "Writes", kind: "write" }),
    entryNodeId: clientId,
    traffic: { share: clientShare * writeShare },
  };
  const isWriteFirst = replaced[0]?.kind === "write";
  const pair = isWriteFirst ? [write, read] : [read, write];

  const firstReplaced = replaced[0];
  return {
    ...workload,
    requestClasses: workload.requestClasses.flatMap((requestClass) => {
      if (requestClass === firstReplaced) return pair;
      return isReplaced.has(requestClass) ? [] : [requestClass];
    }),
  };
};

/**
 * The workload with a read class and a write class added that enter at one client, after every
 * other request class. Their shares add up to one, so the client sends the base rate. The ids are
 * `<client>-read` and `<client>-write`, or the next free ones.
 */
export const withClientReadWritePair = (
  workload: WorkloadInput,
  clientId: string,
  writeShare: number,
): WorkloadInput => {
  const takenIds = new Set(workload.requestClasses.map((requestClass) => requestClass.id));
  const pair = readWriteRequestClassesFrom(clientId, writeShare).map((requestClass) => ({
    ...requestClass,
    id: toFreeId(`${clientId}-${requestClass.id}`, takenIds),
  }));
  return { ...workload, requestClasses: [...workload.requestClasses, ...pair] };
};
