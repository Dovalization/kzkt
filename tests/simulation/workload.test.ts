import { buildComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import {
  buildDefaultWorkload,
  readWriteRequestClassesFrom,
  toActiveRequestClassKinds,
  toRequestClassEntryRates,
  toRequestClassKinds,
  toSimpleWorkload,
  withClientReadWritePair,
  withClientWriteShare,
  withoutRpsSource,
  withRequestClassAdded,
  withRps,
} from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

const REGISTRY = buildComponentRegistry();

/**
 * A share and an absolute rate entering at different nodes — the case the
 * breakdown exists to make legible, and the one a scalar total hides.
 */
const mixed: WorkloadInput = {
  rps: 2000,
  requestClasses: [
    { id: "user", label: "User traffic", entryNodeId: "client", traffic: { share: 1 } },
    { id: "batch", label: "Nightly batch", entryNodeId: "worker", traffic: { rps: 500 } },
  ],
};

const design: Design = {
  title: "Two sources",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "worker", componentId: "client", replicas: 1 },
    { id: "db", componentId: "nosql-store", replicas: 4 },
  ],
  edges: [
    { id: "client-db", from: { nodeId: "client" }, to: { nodeId: "db" }, mode: "sync", fanout: 1 },
    { id: "worker-db", from: { nodeId: "worker" }, to: { nodeId: "db" }, mode: "sync", fanout: 1 },
  ],
};

describe("request class entry rates", () => {
  it("scales a share with the traffic slider", () => {
    const [user] = toRequestClassEntryRates(mixed, 4);

    expect(user?.rps).toBe(8000);
    expect(user?.scalesWithTraffic).toBe(true);
  });

  it("leaves an absolute rate alone, however far the slider goes", () => {
    // Turning up user traffic does not speed up your nightly batch job. The
    // reading has to show this holding still, which is why the flag is carried
    // rather than re-derived by whoever draws it.
    const rateAt = (factor: number) =>
      toRequestClassEntryRates(mixed, factor).find((each) => each.requestClassId === "batch");

    expect(rateAt(1)?.rps).toBe(500);
    expect(rateAt(8)?.rps).toBe(500);
    expect(rateAt(8)?.scalesWithTraffic).toBe(false);
  });

  it("defaults to 1×, so an unset slider is the workload as written", () => {
    expect(
      toRequestClassEntryRates(mixed).find((each) => each.requestClassId === "user")?.rps,
    ).toBe(2000);
  });

  /**
   * The reason this is one function rather than two. The breakdown above the
   * canvas and the load the solver injects are the same claim, so a divergence
   * between them is a reading that lies — the class of bug nobody reports
   * because the numbers each look plausible alone.
   */
  it("agrees with what the solver actually injects, per request class and per source", () => {
    const result = solve(
      { design, workload: mixed, registryVersion: "test", trafficFactor: 3 },
      { components: REGISTRY },
    );
    const entries = toRequestClassEntryRates(mixed, 3);

    entries.forEach((entry) => {
      expect(
        result.nodes[entry.source]?.byRequestClass?.[entry.requestClassId]?.offeredRps,
      ).toBeCloseTo(entry.rps, 6);
    });

    const declared = entries.reduce((sum, entry) => sum + entry.rps, 0);
    expect(result.system.totalRps).toBeCloseTo(declared, 6);
  });
});

describe("the default workload", () => {
  it("points its only request class at the node it was given", () => {
    const workload = buildDefaultWorkload("seed-node");
    const [only] = toRequestClassEntryRates(workload);

    expect(workload.requestClasses).toHaveLength(1);
    expect(only?.source).toBe("seed-node");
    expect(only?.scalesWithTraffic).toBe(true);
  });
});

describe("the read/write split", () => {
  it("reads the un-split default as 0% writes, without touching it", () => {
    // The point of the whole detection: a workload nobody has split yet stays
    // exactly the one request class `buildDefaultWorkload` wrote, and the panel can
    // still show it as a ratio.
    const workload = buildDefaultWorkload("client");

    expect(toSimpleWorkload(workload)).toEqual({ source: "client", writeShare: 0 });
    expect(workload.requestClasses).toHaveLength(1);
  });

  it("reads a lone write-only request class as 100% writes", () => {
    const workload: WorkloadInput = {
      rps: 2000,
      requestClasses: [
        { id: "w", label: "Writes", entryNodeId: "client", kind: "write", traffic: { share: 1 } },
      ],
    };

    expect(toSimpleWorkload(workload)).toEqual({ source: "client", writeShare: 1 });
  });

  it("round-trips a ratio through the two request classes it expands into", () => {
    const requestClasses = readWriteRequestClassesFrom("client", 0.3);
    const workload: WorkloadInput = { rps: 2000, requestClasses: requestClasses };

    expect(toSimpleWorkload(workload)).toEqual({ source: "client", writeShare: 0.3 });
  });

  it("mints the same two ids however the ratio moves, so re-splitting is idempotent", () => {
    const first = readWriteRequestClassesFrom("client", 0.1).map((each) => each.id);
    const second = readWriteRequestClassesFrom("client", 0.9).map((each) => each.id);

    expect(first).toEqual(second);
    expect(first).toEqual(["read", "write"]);
  });

  it("is not simple past two request classes", () => {
    const workload: WorkloadInput = {
      rps: 2000,
      requestClasses: [
        {
          id: "read",
          label: "Reads",
          entryNodeId: "client",
          kind: "read",
          traffic: { share: 0.5 },
        },
        {
          id: "write",
          label: "Writes",
          entryNodeId: "client",
          kind: "write",
          traffic: { share: 0.3 },
        },
        { id: "batch", label: "Batch", entryNodeId: "worker", traffic: { rps: 500 } },
      ],
    };

    expect(toSimpleWorkload(workload)).toBeUndefined();
  });

  it("is not simple when both request classes are the same kind", () => {
    const workload: WorkloadInput = {
      rps: 2000,
      requestClasses: [
        { id: "a", label: "A", entryNodeId: "client", kind: "read", traffic: { share: 0.5 } },
        { id: "b", label: "B", entryNodeId: "client", kind: "read", traffic: { share: 0.5 } },
      ],
    };

    expect(toSimpleWorkload(workload)).toBeUndefined();
  });

  it("is not simple when the two request classes enter at different nodes", () => {
    // The exact case the open request class array exists for — batch traffic
    // entering from a scheduler rather than the client — and it has to fall
    // through to the full editor rather than silently collapsing to one
    // entry point.
    const workload: WorkloadInput = {
      rps: 2000,
      requestClasses: [
        {
          id: "read",
          label: "Reads",
          entryNodeId: "client",
          kind: "read",
          traffic: { share: 0.7 },
        },
        {
          id: "write",
          label: "Writes",
          entryNodeId: "worker",
          kind: "write",
          traffic: { share: 0.3 },
        },
      ],
    };

    expect(toSimpleWorkload(workload)).toBeUndefined();
  });

  it("is not simple when a request class carries a fixed rate instead of a share", () => {
    const workload: WorkloadInput = {
      rps: 2000,
      requestClasses: [
        {
          id: "read",
          label: "Reads",
          entryNodeId: "client",
          kind: "read",
          traffic: { share: 0.7 },
        },
        {
          id: "write",
          label: "Writes",
          entryNodeId: "client",
          kind: "write",
          traffic: { rps: 300 },
        },
      ],
    };

    expect(toSimpleWorkload(workload)).toBeUndefined();
  });
});

describe("the request classes a rule can see", () => {
  const parked: WorkloadInput = {
    rps: 1000,
    requestClasses: [
      { id: "reads", label: "Reads", entryNodeId: "client", traffic: { share: 1 } },
      {
        id: "shares",
        label: "Parked",
        entryNodeId: "client",
        traffic: { share: 0 },
        kind: "write",
      },
      {
        id: "absolute",
        label: "Also parked",
        entryNodeId: "client",
        traffic: { rps: 0 },
        kind: "write",
      },
    ],
  };

  it("leaves out a request class declared at no rate at all", () => {
    // A parked traffic class is a real thing to author and is not traffic. A
    // rule asking what an edge carries is asking about traffic.
    expect([...toActiveRequestClassKinds(parked).keys()]).toEqual(["reads"]);
  });

  it("keeps the solver's own view of them, which is every declared request class", () => {
    // Unfiltered on purpose: a zero-rate write contributes zero to `writeRate`
    // either way, so charging it moves no number, and dropping it there would
    // quietly rewrite what a design says about itself.
    expect([...toRequestClassKinds(parked).keys()]).toEqual(["reads", "shares", "absolute"]);
  });

  it("reads the declared rate, not the resolved one", () => {
    // There is no traffic factor here, and that is the point: a share of zero
    // is zero at every factor, so the declaration answers it. Resolving would
    // make a slider at zero silence every kind-based rule.
    const live: WorkloadInput = {
      rps: 1000,
      requestClasses: [
        {
          id: "writes",
          label: "Writes",
          entryNodeId: "client",
          traffic: { share: 1 },
          kind: "write",
        },
      ],
    };

    expect(toActiveRequestClassKinds(live).get("writes")).toBe("write");
  });

  it("defaults an unstated kind to read, the same way the solver does", () => {
    expect(toActiveRequestClassKinds(parked).get("reads")).toBe("read");
  });
});

describe("withRequestClassAdded (A70)", () => {
  const twoClasses: WorkloadInput = {
    rps: 1000,
    requestClasses: [
      { id: "checkout", label: "Checkout", entryNodeId: "client", traffic: { share: 0.75 } },
      { id: "status", label: "Order status", entryNodeId: "client", traffic: { share: 0.25 } },
      { id: "batch", label: "Batch", entryNodeId: "worker", traffic: { rps: 40 } },
    ],
  };
  const added = { id: "request-class-1", label: "New request class", entryNodeId: "client" };

  it("takes a third of the shared traffic, and the others keep their ratio", () => {
    const shares = withRequestClassAdded(twoClasses, added).requestClasses.map(
      (requestClass) => requestClass.traffic,
    );

    expect(shares).toEqual([{ share: 0.5 }, { share: 0.25 / 1.5 }, { rps: 40 }, { share: 1 / 3 }]);
  });

  it("leaves the total share where it was, so the headline rate does not move", () => {
    const total = withRequestClassAdded(twoClasses, added).requestClasses.reduce(
      (sum, requestClass) =>
        sum + ("share" in requestClass.traffic ? requestClass.traffic.share : 0),
      0,
    );

    expect(total).toBeCloseTo(1);
  });

  it("takes the whole headline rate when no class is on a share", () => {
    const onlyFixed: WorkloadInput = {
      rps: 100,
      requestClasses: [
        { id: "batch", label: "Batch", entryNodeId: "worker", traffic: { rps: 40 } },
      ],
    };

    expect(withRequestClassAdded(onlyFixed, added).requestClasses.at(-1)?.traffic).toEqual({
      share: 1,
    });
  });
});

describe("withRps", () => {
  const assumed: WorkloadInput = {
    ...buildDefaultWorkload("client"),
    rps: 200,
    provenance: { rps: { source: "assumed" } },
  };

  it("changes the rate, and removes the entry that says an import chose it (A50)", () => {
    expect(withRps(assumed, 750)).toEqual({ ...buildDefaultWorkload("client"), rps: 750 });
  });

  it("keeps the entry when the rate does not change", () => {
    expect(withRps(assumed, 200)).toBe(assumed);
  });

  it("changes the rate of a workload that has no entry", () => {
    expect(withRps(buildDefaultWorkload("client"), 10).rps).toBe(10);
  });
});

describe("withoutRpsSource", () => {
  const assumed: WorkloadInput = {
    ...buildDefaultWorkload("client"),
    rps: 200,
    provenance: { rps: { source: "assumed" } },
  };

  it("removes the entry and keeps the rate, for a user who confirms it", () => {
    expect(withoutRpsSource(assumed)).toEqual({ ...buildDefaultWorkload("client"), rps: 200 });
  });

  it("is the same workload when the rate has no entry", () => {
    const stated = buildDefaultWorkload("client");

    expect(withoutRpsSource(stated)).toBe(stated);
  });
});

describe("one client's read/write split", () => {
  const twoClients: WorkloadInput = {
    rps: 1000,
    requestClasses: [
      {
        id: "browse",
        label: "Browse",
        entryNodeId: "web",
        kind: "read",
        traffic: { share: 0.6 },
        payloadBytes: 2048,
        color: "#4f9",
      },
      {
        id: "partner-feed",
        label: "Partner feed",
        entryNodeId: "partner",
        kind: "write",
        traffic: { share: 0.4 },
        color: "#f94",
      },
      { id: "nightly", label: "Nightly", entryNodeId: "web", traffic: { rps: 50 } },
    ],
  };

  const shareOf = (workload: WorkloadInput, id: string) => {
    const traffic = workload.requestClasses.find((each) => each.id === id)?.traffic;
    return traffic !== undefined && "share" in traffic ? traffic.share : undefined;
  };

  it("splits the client's own share, so no client's rate moves", () => {
    const next = withClientWriteShare(twoClients, "web", 0.25);

    expect(shareOf(next, "browse")).toBeCloseTo(0.45);
    expect(shareOf(next, "web-write")).toBeCloseTo(0.15);
    expect(shareOf(next, "partner-feed")).toBe(0.4);
  });

  it("leaves every other client's request classes as they were", () => {
    const next = withClientWriteShare(twoClients, "web", 0.25);

    expect(next.requestClasses.find((each) => each.id === "partner-feed")).toBe(
      twoClients.requestClasses[1],
    );
  });

  it("keeps the read class's id, payload and colour, and the client's fixed-rate class", () => {
    const next = withClientWriteShare(twoClients, "web", 0.25);

    expect(next.requestClasses.map((each) => each.id)).toEqual([
      "browse",
      "web-write",
      "partner-feed",
      "nightly",
    ]);
    expect(next.requestClasses[0]).toMatchObject({ payloadBytes: 2048, color: "#4f9" });
  });

  it("reads back the same split when it is set twice", () => {
    const once = withClientWriteShare(twoClients, "web", 0.25);
    const twice = withClientWriteShare(once, "web", 0.25);

    expect(twice).toEqual(once);
  });

  it("does not take an id another client already has", () => {
    const taken: WorkloadInput = {
      ...twoClients,
      requestClasses: [
        ...twoClients.requestClasses,
        { id: "web-write", label: "Elsewhere", entryNodeId: "partner", traffic: { share: 0 } },
      ],
    };

    const ids = withClientWriteShare(taken, "web", 0.25).requestClasses.map((each) => each.id);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it("keeps the order and all else of the two classes, where the write stands first", () => {
    const writeFirst: WorkloadInput = {
      rps: 1000,
      requestClasses: [
        {
          id: "checkout",
          label: "Checkout",
          entryNodeId: "web",
          kind: "write",
          traffic: { share: 0.3 },
        },
        { id: "status", label: "Order status", entryNodeId: "web", traffic: { share: 0.7 } },
      ],
    };

    const next = withClientWriteShare(writeFirst, "web", 0.3);

    expect(next).toEqual(writeFirst);
  });

  it("returns the workload unchanged for a client that sends nothing on a share", () => {
    expect(withClientWriteShare(twoClients, "nobody", 0.5)).toBe(twoClients);
  });
});

describe("a read and write pair added at one client", () => {
  const atWeb: WorkloadInput = {
    rps: 1000,
    requestClasses: readWriteRequestClassesFrom("web", 0.3),
  };

  it("appends the pair at the client, after every other request class, sending the base rate", () => {
    const next = withClientReadWritePair(atWeb, "partner", 0.25);

    expect(next.rps).toBe(1000);
    expect(next.requestClasses.slice(0, 2)).toEqual(atWeb.requestClasses);
    expect(next.requestClasses.slice(2)).toEqual([
      {
        id: "partner-read",
        label: "Reads",
        entryNodeId: "partner",
        kind: "read",
        traffic: { share: 0.75 },
      },
      {
        id: "partner-write",
        label: "Writes",
        entryNodeId: "partner",
        kind: "write",
        traffic: { share: 0.25 },
      },
    ]);
  });

  it("takes the next free ids when the client's own are taken", () => {
    const taken: WorkloadInput = {
      rps: 1000,
      requestClasses: [
        { id: "partner-read", label: "Old", entryNodeId: "web", traffic: { share: 1 } },
      ],
    };

    const ids = withClientReadWritePair(taken, "partner", 0).requestClasses.map(
      (requestClass) => requestClass.id,
    );

    expect(ids).toEqual(["partner-read", "partner-read-2", "partner-write"]);
  });
});
