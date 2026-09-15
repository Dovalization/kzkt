import { loadComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { connectCommands } from "@/board/interaction/connect-edge";

import type { Connection } from "@/board/interaction/connect-edge";
import type { Design } from "kzkt/design/design";

/**
 * What a connection gesture writes.
 *
 * Both ends are written down at birth. The end the release landed on is the user's
 * when it landed on a dot and the board's when it landed on a face; the end the drag
 * started from is the board's, chosen with the far end already settled. ADR-039, and
 * `connect-edge.ts` has the measurement behind writing the board's picks down.
 */

const REGISTRY = loadComponentRegistry();

/** `api` on the left, `db` to its right: a face drop arrives at `db`'s left. */
const design: Design = {
  schema: "sdc/design@1",
  title: "Connect",
  nodes: [
    { id: "api", component: "compute.app_server", replicas: 1 },
    { id: "db", component: "storage.sql", replicas: 1 },
  ],
  edges: [],
  layout: { api: { x: 0, y: 0 }, db: { x: 600, y: 0 } },
};

const connection = (to: Partial<Connection["to"]> = {}): Connection => ({
  edgeId: "new-edge",
  from: { node: "api", port: "out" },
  to: { node: "db", port: undefined, side: undefined, slot: undefined, ...to },
  source: REGISTRY.get("compute.app_server"),
  target: REGISTRY.get("storage.sql"),
});

const connect = (to: Partial<Connection["to"]> = {}) =>
  connectCommands(connection(to), design, REGISTRY);

const routeIn = (commands: ReturnType<typeof connectCommands>) =>
  commands.find((command) => command.op === "setEdgeRoute");

describe("an edge out of a queue or a stream", () => {
  const modeFrom = (sourceId: string, targetId: string) => {
    const [added] = connectCommands(
      { ...connection(), source: REGISTRY.get(sourceId), target: REGISTRY.get(targetId) },
      design,
      REGISTRY,
    );
    return added?.op === "addEdge" ? added.edge.mode : undefined;
  };

  it("starts async, because the buffer does not wait on its consumer", () => {
    // A69. The worker declares no inbound mode, so the target alone made this
    // edge sync, and the stream then waited on its consumer.
    expect(modeFrom("queue.broker", "compute.worker")).toBe("async");
    expect(modeFrom("stream.log", "compute.worker")).toBe("async");
    expect(modeFrom("stream.topic", "compute.worker")).toBe("async");
  });

  it("leaves an edge out of anything else to its target", () => {
    expect(modeFrom("compute.app_server", "compute.worker")).toBe("sync");
    expect(modeFrom("compute.app_server", "queue.broker")).toBe("async");
  });
});

describe("the port a new edge lands on", () => {
  it("keeps the port the release named, not just its side", () => {
    /*
     * **It kept only the side until 2026-09-09.** A card draws its ports while a line is
     * in the air, so the user aimed at one of five and the router put the line wherever
     * it liked on that side — the same gap `finishEdgeEnd` had for an end being moved,
     * on the gesture people use most.
     */
    const route = routeIn(connect({ side: "top", slot: 3 }));

    expect(route?.op === "setEdgeRoute" ? route.route.to : undefined).toEqual({
      side: "top",
      slot: 3,
    });
  });

  it("gives the end to the board when the release landed on a card's face", () => {
    // A face drop names nothing; the board chooses the side from where `api` sits.
    const route = routeIn(connect());

    expect(route?.op === "setEdgeRoute" ? route.route.to : undefined).toEqual({ side: "left" });
  });
});

describe("what a connection writes", () => {
  it("writes both ends, the board's picks at the sides the router settled on", () => {
    // Dropping on a face no longer means "you choose, for ever". It means the
    // board chooses ONCE, writes the answer down, and holds it — which is what
    // takes side flips to zero on a hand-built board.
    expect(routeIn(connect())).toEqual({
      op: "setEdgeRoute",
      edgeId: "new-edge",
      route: { from: { side: "right" }, to: { side: "left" } },
    });
  });

  it("lets a dot beat the router for the end it landed on, and chooses the other end to suit", () => {
    // The half of 51.2 that survives the inversion: a release on a dot is
    // something somebody did on purpose, and a dot the release will not honour
    // is an affordance with nothing to check it. The source end is chosen with
    // the dot already settled.
    expect(routeIn(connect({ side: "top", slot: 2 }))).toEqual({
      op: "setEdgeRoute",
      edgeId: "new-edge",
      route: { from: { side: "right" }, to: { side: "top", slot: 2 } },
    });
  });

  it("writes the route in the same batch as the edge", () => {
    // One undo, and no reachable state where a route names an edge that does
    // not exist yet.
    expect(connect().map((command) => command.op)).toEqual(["addEdge", "setEdgeRoute"]);
  });
});

describe("the edge a connection mints", () => {
  it("takes its mode from the component being connected TO", () => {
    // `ComponentDefinition.inboundEdgeMode` is the one field the target decides,
    // which is why an edge into a queue is async whoever draws it.
    const [added] = connectCommands(
      { ...connection(), target: REGISTRY.get("queue.broker") },
      design,
      REGISTRY,
    );

    expect(added?.op === "addEdge" ? added.edge.mode : undefined).toBe("async");
  });

  it("falls back to sync when the target says nothing, or is not in the registry", () => {
    const [known] = connect();
    const [missing] = connectCommands({ ...connection(), target: undefined }, design, REGISTRY);

    expect(known?.op === "addEdge" ? known.edge.mode : undefined).toBe("sync");
    expect(missing?.op === "addEdge" ? missing.edge.mode : undefined).toBe("sync");
  });

  it("carries the target's port when the release named one, and omits it otherwise", () => {
    const [onDot] = connect({ port: "write" });
    const [onFace] = connect();

    expect(onDot?.op === "addEdge" ? onDot.edge.to : undefined).toEqual({
      node: "db",
      port: "write",
    });
    expect(onFace?.op === "addEdge" ? onFace.edge.to : undefined).toEqual({ node: "db" });
  });

  it("names the port it left by, which is a different thing from the side", () => {
    // The dot a drag starts on is geometry — a card draws its one out port on
    // every side — where the side is which face the line is held to. The port
    // is what the document needs; the side is what the router is told.
    const [added] = connect({ side: "bottom", slot: 1 });

    expect(added?.op === "addEdge" ? added.edge.from : undefined).toEqual({
      node: "api",
      port: "out",
    });
  });
});
