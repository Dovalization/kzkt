import { describe, expect, it } from "vitest";

import { createSeedScene } from "@/engine/new-scene";
import {
  assertSceneIntegrity,
  findIntegrityProblems,
  SceneIntegrityError,
} from "@/engine/scene-integrity";
import { loadComponentRegistry } from "@/lib/registry";

import type { Scene } from "@/engine/schema";

const REGISTRY = loadComponentRegistry();

const problems = (scene: Scene) => findIntegrityProblems(scene, REGISTRY);

const base = (): Scene => ({
  schema: "sdc/scene@1",
  id: "scene-1",
  title: "Base",
  nodes: [
    { id: "client", component: "traffic.client", replicas: 1 },
    { id: "api", component: "compute.app_server", replicas: 2 },
  ],
  edges: [
    {
      id: "client-api",
      from: { node: "client" },
      to: { node: "api" },
      mode: "sync",
      fanout: { byClass: { default: 1 } },
    },
  ],
});

describe("a scene entering the system", () => {
  it("accepts the seed scene", () => {
    // The regression guard for the bug that motivated this module: the seed
    // scene named `client`, the registry declares `traffic.client`, and every
    // test passed because nothing resolved component ids.
    expect(problems(createSeedScene(() => crypto.randomUUID()))).toEqual([]);
  });

  it("accepts a well-formed scene", () => {
    expect(problems(base())).toEqual([]);
  });
});

describe("component resolution", () => {
  it("catches a component id that is not in the registry", () => {
    const scene = base();
    const wrong: Scene = {
      ...scene,
      // The exact value the seed scene shipped with: the filename, not the id.
      nodes: scene.nodes.map((node) =>
        node.id === "client" ? { ...node, component: "client" } : node,
      ),
    };

    expect(problems(wrong)).toEqual([
      { subject: "client", detail: "names component `client`, which is not in the registry" },
    ]);
  });
});

describe("references", () => {
  it("catches an edge pointing at a node that is gone", () => {
    const scene = base();
    const dangling: Scene = { ...scene, nodes: scene.nodes.filter((node) => node.id !== "api") };

    expect(problems(dangling)).toEqual([
      { subject: "client-api", detail: "points at node `api`, which is not in this scene" },
    ]);
  });

  it("catches a port key the component does not declare", () => {
    const scene = base();
    const mistyped: Scene = {
      ...scene,
      edges: scene.edges.map((edge) => ({ ...edge, from: { node: "client", port: "request" } })),
    };

    expect(problems(mistyped)).toEqual([
      {
        subject: "client-api",
        detail: "uses out port `request` on `client`, which has no such port",
      },
    ]);
  });

  it("accepts a port key the component does declare", () => {
    const scene = base();
    const wired: Scene = {
      ...scene,
      edges: scene.edges.map((edge) => ({
        ...edge,
        from: { node: "client", port: "requests" },
        to: { node: "api", port: "requests" },
      })),
    };

    expect(problems(wired)).toEqual([]);
  });

  it("catches a container claiming something that is not in the scene", () => {
    const scene: Scene = {
      ...base(),
      containers: [{ id: "zone", label: "Backend", kind: "trust_zone", children: ["ghost"] }],
    };

    expect(problems(scene)).toEqual([
      { subject: "zone", detail: "claims a child `ghost` that is not in this scene" },
    ]);
  });
});

describe("duplicate ids", () => {
  it("catches two nodes sharing one id", () => {
    const scene = base();
    const collided: Scene = {
      ...scene,
      nodes: [...scene.nodes, { id: "client", component: "traffic.client", replicas: 1 }],
    };

    expect(problems(collided)).toContainEqual({
      subject: "client",
      detail: "two nodes share this id, so anything referring to it is ambiguous",
    });
  });
});

describe("reporting", () => {
  it("returns every problem, not the first", () => {
    const scene: Scene = {
      ...base(),
      nodes: [
        { id: "a", component: "nope.one", replicas: 1 },
        { id: "b", component: "nope.two", replicas: 1 },
      ],
    };

    // A mistyped component id is rarely alone, and fixing them one reload at a
    // time turns a single edit into a queue. Both bad components here, and both
    // ends of the edge they orphaned.
    expect(problems(scene).map((problem) => problem.subject)).toEqual([
      "a",
      "b",
      "client-api",
      "client-api",
    ]);
  });

  it("carries the problems on the error, not only in its message", () => {
    const scene: Scene = {
      ...base(),
      nodes: [{ id: "a", component: "nope.one", replicas: 1 }],
    };

    expect(() => assertSceneIntegrity(scene, REGISTRY)).toThrow(SceneIntegrityError);

    try {
      assertSceneIntegrity(scene, REGISTRY);
      expect.unreachable("assertSceneIntegrity should have thrown");
    } catch (cause) {
      expect(cause).toBeInstanceOf(SceneIntegrityError);
      expect((cause as SceneIntegrityError).problems[0]?.subject).toBe("a");
    }
  });

  it("says nothing about a scene that is fine", () => {
    expect(() => assertSceneIntegrity(base(), REGISTRY)).not.toThrow();
  });
});
