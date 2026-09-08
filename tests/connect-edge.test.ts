import { loadComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { connectCommands } from "@/board/interaction/connect-edge";

import type { Connection, SettledSides } from "@/board/interaction/connect-edge";

/**
 * What a connection gesture writes.
 *
 * **An edge is born FIXED**, at the sides the router would have given it — so
 * connecting moves no line, and the edge then holds those sides when a
 * neighbour moves. `connect-edge.ts` has the measurement and the draw.io
 * precedent. What the release still decides is the end it lands on: a dot is a
 * statement and beats the router's pick for that end.
 */

const REGISTRY = loadComponentRegistry();

const connection = (to: Partial<Connection["to"]> = {}): Connection => ({
  edgeId: "new-edge",
  from: { node: "api", port: "out" },
  to: { node: "db", port: undefined, side: undefined, ...to },
  target: REGISTRY.get("storage.sql"),
});

const SETTLED: SettledSides = { from: "right", to: "left" };

const routeIn = (commands: ReturnType<typeof connectCommands>) =>
  commands.find((command) => command.op === "setEdgeRoute");

describe("what a connection fixes", () => {
  it("fixes both ends at the sides the router settled on", () => {
    // Dropping on a face no longer means "you choose, for ever". It means the
    // board chooses ONCE, writes the answer down, and holds it — which is what
    // takes side flips to zero on a hand-built board.
    expect(routeIn(connectCommands(connection(), SETTLED))).toEqual({
      op: "setEdgeRoute",
      edgeId: "new-edge",
      route: { from: { side: "right" }, to: { side: "left" } },
    });
  });

  it("lets a dot beat the router for the end it landed on", () => {
    // The half of 51.2 that survives the inversion: a release on a dot is
    // something somebody did on purpose, and a dot the release will not honour
    // is an affordance with nothing to check it.
    expect(routeIn(connectCommands(connection({ side: "top" }), SETTLED))).toEqual({
      op: "setEdgeRoute",
      edgeId: "new-edge",
      route: { from: { side: "right" }, to: { side: "top" } },
    });
  });

  it("writes the route in the same batch as the edge", () => {
    // One undo, and no reachable state where a route names an edge that does
    // not exist yet.
    const commands = connectCommands(connection(), SETTLED);

    expect(commands.map((command) => command.op)).toEqual(["addEdge", "setEdgeRoute"]);
  });
});

describe("the edge a connection mints", () => {
  it("takes its mode from the component being connected TO", () => {
    // `ComponentDefinition.inboundEdgeMode` is the one field the target decides,
    // which is why an edge into a queue is async whoever draws it.
    const [added] = connectCommands(
      { ...connection(), target: REGISTRY.get("queue.broker") },
      SETTLED,
    );

    expect(added?.op === "addEdge" ? added.edge.mode : undefined).toBe("async");
  });

  it("falls back to sync when the target says nothing, or is not in the registry", () => {
    const [known] = connectCommands(connection(), SETTLED);
    const [missing] = connectCommands({ ...connection(), target: undefined }, SETTLED);

    expect(known?.op === "addEdge" ? known.edge.mode : undefined).toBe("sync");
    expect(missing?.op === "addEdge" ? missing.edge.mode : undefined).toBe("sync");
  });

  it("carries the target's port when the release named one, and omits it otherwise", () => {
    const [onDot] = connectCommands(connection({ port: "write" }), SETTLED);
    const [onFace] = connectCommands(connection(), SETTLED);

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
    const [added] = connectCommands(connection({ side: "bottom" }), SETTLED);

    expect(added?.op === "addEdge" ? added.edge.from : undefined).toEqual({
      node: "api",
      port: "out",
    });
  });
});
