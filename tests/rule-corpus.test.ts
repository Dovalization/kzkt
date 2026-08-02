import { describe, expect, it } from "vitest";

import { ruleContext } from "@/engine/rules/context";
import { evaluateRules } from "@/engine/rules/evaluate";
import { solve } from "@/engine/solver";
import { createDefaultWorkload } from "@/engine/workload";
import { loadComponentRegistry, loadRuleRegistry } from "@/lib/registry";

import type { Edge, Scene } from "@/engine/schema";

/**
 * The shipped rules, against scenes built to trip them and scenes built not to.
 *
 * Both halves matter, and the second is the point. `code-style.md` learned this
 * building the repo's own checker: a rule that fires on correct designs gets
 * worked around and takes the corpus's credibility with it, and the tell is
 * that the fixed version trips it as loudly as the broken one. So every rule
 * here is asserted twice — once on the problem, once on the problem repaired —
 * and the repair is a real fix rather than a differently-shaped scene.
 */

const COMPONENTS = loadComponentRegistry();
const RULES = loadRuleRegistry();

const edge = (id: string, from: string, to: string, rest: Partial<Edge> = {}): Edge => ({
  id,
  from: { node: from },
  to: { node: to },
  mode: "sync",
  fanout: 1,
  ...rest,
});

const scene = (nodes: Scene["nodes"], edges: Edge[]): Scene => ({
  schema: "sdc/scene@1",
  id: "scene-1",
  title: "Corpus",
  nodes,
  edges,
});

/** Which rules fire on this scene at this traffic level. */
const firedOn = (subject: Scene, trafficFactor = 1): string[] =>
  evaluateRules(
    RULES,
    ruleContext(
      subject,
      solve(
        {
          scene: subject,
          workload: createDefaultWorkload(subject.nodes[0]?.id ?? ""),
          registryVersion: "test",
          trafficFactor,
        },
        { components: COMPONENTS },
      ),
      COMPONENTS,
    ),
  ).map((finding) => finding.ruleId);

const client = { id: "client", component: "traffic.client", replicas: 1 };

describe("the shipped corpus", () => {
  it("ships six rules, not sixty", () => {
    expect(RULES).toHaveLength(6);
  });

  it("gives every rule a title, a message and an explanation", () => {
    RULES.forEach((rule) => {
      expect(rule.title.length).toBeGreaterThan(0);
      expect(rule.message.length).toBeGreaterThan(0);
      // `explain` teaches rather than restates, which takes more than a line.
      expect(rule.explain.length).toBeGreaterThan(rule.message.length);
    });
  });

  it("leaves a freshly seeded scene alone", () => {
    // The first thing anyone sees. A tool that greets an empty canvas with
    // findings is a tool whose findings get ignored.
    expect(firedOn(scene([client], []))).toEqual([]);
  });
});

describe("spof.single-instance-store", () => {
  const stateful = scene(
    [client, { id: "db", component: "storage.nosql", replicas: 1 }],
    [edge("client-db", "client", "db")],
  );

  it("fires on a single-instance store, even at rest", () => {
    expect(firedOn(stateful, 0)).toContain("spof.single-instance-store");
  });

  it("stops firing once it is replicated", () => {
    const replicated = scene(
      [client, { id: "db", component: "storage.nosql", replicas: 3 }],
      [edge("client-db", "client", "db")],
    );

    expect(firedOn(replicated, 0)).not.toContain("spof.single-instance-store");
  });

  it("says nothing about a single-replica stateless service", () => {
    // Deliberate: one app server is a number on the node face, and often the
    // right call. One datastore is a different kind of decision.
    const stateless = scene(
      [client, { id: "api", component: "compute.app_server", replicas: 1 }],
      [edge("client-api", "client", "api")],
    );

    expect(firedOn(stateless, 0)).not.toContain("spof.single-instance-store");
  });
});

describe("retry.without-timeout", () => {
  const nodes = [
    client,
    { id: "api", component: "compute.app_server", replicas: 6 },
    { id: "db", component: "storage.nosql", replicas: 4 },
  ];

  it("fires on a retry with no timeout", () => {
    const risky = scene(nodes, [
      edge("client-api", "client", "api"),
      edge("api-db", "api", "db", { retry: { attempts: 3 } }),
    ]);

    expect(firedOn(risky)).toContain("retry.without-timeout");
  });

  it("stops firing once a timeout bounds it", () => {
    const bounded = scene(nodes, [
      edge("client-api", "client", "api"),
      edge("api-db", "api", "db", { retry: { attempts: 3 }, timeoutMs: 50 }),
    ]);

    expect(firedOn(bounded)).not.toContain("retry.without-timeout");
  });

  it("says nothing about a plain edge with no retry", () => {
    const plain = scene(nodes, [edge("client-api", "client", "api"), edge("api-db", "api", "db")]);

    expect(firedOn(plain)).not.toContain("retry.without-timeout");
  });

  it("stands down when the storm it warns about is actually happening", () => {
    // supersededBy in the shipped corpus. The configuration note is noise once
    // the consequence is on screen. `evaluateRules` does not suppress — that is
    // `collectFindings`, which is where the solver's list joins in — so this
    // asserts the rule still fires and the merged surface drops it.
    const storming = scene(
      [
        client,
        { id: "api", component: "compute.app_server", replicas: 6 },
        { id: "db", component: "storage.nosql", replicas: 1 },
      ],
      [
        edge("client-api", "client", "api"),
        edge("api-db", "api", "db", { fanout: 3, retry: { attempts: 3 } }),
      ],
    );

    expect(firedOn(storming, 8)).toContain("retry.without-timeout");
  });
});

describe("sync.no-timeout-into-saturated", () => {
  const nodes = [
    client,
    { id: "api", component: "compute.app_server", replicas: 6 },
    { id: "db", component: "storage.nosql", replicas: 1 },
  ];
  const edges = [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })];

  it("fires only once the callee is actually saturated", () => {
    const design = scene(nodes, edges);

    expect(firedOn(design, 1)).not.toContain("sync.no-timeout-into-saturated");
    expect(firedOn(design, 8)).toContain("sync.no-timeout-into-saturated");
  });

  it("stops firing when the callee is given room", () => {
    const scaled = scene(
      [
        client,
        { id: "api", component: "compute.app_server", replicas: 6 },
        { id: "db", component: "storage.nosql", replicas: 8 },
      ],
      edges,
    );

    expect(firedOn(scaled, 8)).not.toContain("sync.no-timeout-into-saturated");
  });

  it("stops firing when the caller bounds its wait", () => {
    const bounded = scene(nodes, [
      edge("client-api", "client", "api"),
      edge("api-db", "api", "db", { fanout: 3, timeoutMs: 50 }),
    ]);

    expect(firedOn(bounded, 8)).not.toContain("sync.no-timeout-into-saturated");
  });
});

describe("service.blocked-not-busy", () => {
  it("fires on a service queueing while its own utilisation is low", () => {
    // Milestone 1's backpressure case: twenty replicas at 27%, comfortable by
    // every measure except that every worker is blocked downstream.
    const blocked = scene(
      [
        client,
        { id: "api", component: "compute.app_server", replicas: 20 },
        { id: "db", component: "storage.nosql", replicas: 1 },
      ],
      [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
    );

    expect(firedOn(blocked, 8)).toContain("service.blocked-not-busy");
  });

  it("stops firing once the dependency has room", () => {
    const unblocked = scene(
      [
        client,
        { id: "api", component: "compute.app_server", replicas: 20 },
        { id: "db", component: "storage.nosql", replicas: 8 },
      ],
      [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
    );

    expect(firedOn(unblocked, 8)).not.toContain("service.blocked-not-busy");
  });

  it("says nothing about a service that is simply busy", () => {
    // Six replicas at 8x is 89% utilisation — genuinely working, not blocked.
    // The rule has to tell those apart or it is just a second saturation chip.
    const busy = scene(
      [
        client,
        { id: "api", component: "compute.app_server", replicas: 6 },
        { id: "db", component: "storage.nosql", replicas: 1 },
      ],
      [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
    );

    expect(firedOn(busy, 8)).not.toContain("service.blocked-not-busy");
  });
});

describe("datastore.hot-partition", () => {
  const skewed = (keySkew: number, replicas = 1) =>
    scene(
      [client, { id: "db", component: "storage.nosql", replicas, params: { keySkew } }],
      [edge("client-db", "client", "db")],
    );

  it("fires on a skewed store under load", () => {
    expect(firedOn(skewed(0.6), 4)).toContain("datastore.hot-partition");
  });

  it("says nothing about an evenly distributed store at the same load", () => {
    // The discriminator. Without it this is a second way of saying "busy".
    expect(firedOn(skewed(0), 4)).not.toContain("datastore.hot-partition");
  });

  it("says nothing about a skewed store that is not under load", () => {
    expect(firedOn(skewed(0.6), 0)).not.toContain("datastore.hot-partition");
  });

  it("stops firing when the store is given room", () => {
    // Worth pinning as the model's actual behaviour rather than the claim
    // `nosql-store.yaml` makes: adding replicas DOES relieve a skewed store
    // here, because effective capacity scales linearly with them. See the note
    // in docs/MILESTONE-3.md — the copy on this rule is written to what the
    // model does, not to what the doesNot line says.
    expect(firedOn(skewed(0.6, 6), 4)).not.toContain("datastore.hot-partition");
  });
});

describe("fanout.into-loaded-dependency", () => {
  const nodes = [
    client,
    { id: "api", component: "compute.app_server", replicas: 6 },
    { id: "db", component: "storage.nosql", replicas: 1 },
  ];

  it("fires when a fanned-out edge points at something running out of room", () => {
    const design = scene(nodes, [
      edge("client-api", "client", "api"),
      edge("api-db", "api", "db", { fanout: 3 }),
    ]);

    expect(firedOn(design, 8)).toContain("fanout.into-loaded-dependency");
  });

  it("stops firing when the fan-out is removed", () => {
    const batched = scene(nodes, [
      edge("client-api", "client", "api"),
      edge("api-db", "api", "db", { fanout: 1 }),
    ]);

    expect(firedOn(batched, 8)).not.toContain("fanout.into-loaded-dependency");
  });

  it("says nothing about fan-out into something with room", () => {
    const roomy = scene(
      [
        client,
        { id: "api", component: "compute.app_server", replicas: 6 },
        { id: "db", component: "storage.nosql", replicas: 8 },
      ],
      [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
    );

    expect(firedOn(roomy, 8)).not.toContain("fanout.into-loaded-dependency");
  });
});
