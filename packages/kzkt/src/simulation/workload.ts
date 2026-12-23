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

/**
 * The workload with one more class, which takes 1/(n+1) of the traffic that the n classes with a
 * share carry. Each of them keeps its ratio to the others, so the headline rate does not move
 * (A70). A class with a fixed rate does not change. With no class on a share, the new one takes
 * all of the headline rate.
 */
export const withRequestClassAdded = (
  workload: WorkloadInput,
  added: Omit<RequestClass, "traffic">,
): WorkloadInput => {
  const shares = workload.requestClasses.flatMap((requestClass) =>
    "share" in requestClass.traffic ? [requestClass.traffic.share] : [],
  );
  const shareTotal = shares.length === 0 ? 1 : shares.reduce((total, share) => total + share, 0);
  const keptFraction = shares.length / (shares.length + 1);
  const scaled = workload.requestClasses.map((requestClass) =>
    "share" in requestClass.traffic
      ? { ...requestClass, traffic: { share: requestClass.traffic.share * keptFraction } }
      : requestClass,
  );
  return {
    ...workload,
    requestClasses: [...scaled, { ...added, traffic: { share: shareTotal / (shares.length + 1) } }],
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

type ShareRequestClass = RequestClass & { traffic: { share: number } };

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
