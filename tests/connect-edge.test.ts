import { loadComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { connectCommands } from "@/board/interaction/connect-edge";

import type { Connection } from "@/board/interaction/connect-edge";

/**
 * What a connection gesture writes, and — mostly — what it does not.
 *
 * This was an inline closure in `viewport-controls.ts` and nothing tested it.
 * The rule it holds is the one story E2 fails on: the release decides, and only
 * for the end it lands on. Every assertion here is about which of the two ends
 * a gesture is allowed to speak for.
 */

const REGISTRY = loadComponentRegistry();

const connection = (to: Partial<Connection["to"]> = {}): Connection => ({
  edgeId: "new-edge",
  from: { node: "api", port: "out" },
  to: { node: "db", port: undefined, side: undefined, ...to },
  target: REGISTRY.get("storage.sql"),
});

const routeIn = (commands: ReturnType<typeof connectCommands>) =>
  commands.find((command) => command.op === "setEdgeRoute");

describe("what a release pins", () => {
  it("pins nothing when the edge lands on a card's face", () => {
    // E2: dropping on a face means "connect these two, you choose where" — so
    // the board goes on choosing BOTH attachment points as the cards move.
    const commands = connectCommands(connection());

    expect(commands).toHaveLength(1);
    expect(commands[0]?.op).toBe("addEdge");
  });

  it("pins the end it landed on when that end is a dot", () => {
    const route = routeIn(connectCommands(connection({ side: "top" })));

    expect(route).toEqual({
      op: "setEdgeRoute",
      edgeId: "new-edge",
      route: { to: { side: "top" } },
    });
  });

  it("does not pin the side it was pulled from, however the edge lands", () => {
    /*
     * The change, and the most-cited finding in the edge audit. `connect` used
     * to write `from: { side }` on every edge dragged out of a port, so a board
     * built by hand carried a pin on nearly every edge and `facing` went inert
     * for those ends. E3 states the principle from the other side: dropping
     * precisely at one end is not a statement about the other.
     */
    const onFace = routeIn(connectCommands(connection()));
    const onDot = routeIn(connectCommands(connection({ side: "left" })));

    expect(onFace).toBeUndefined();
    expect(onDot?.op === "setEdgeRoute" ? onDot.route.from : "unset").toBeUndefined();
  });
});

describe("the edge a connection mints", () => {
  it("takes its mode from the component being connected TO", () => {
    // `ComponentDefinition.inboundEdgeMode` is the one field the target decides,
    // which is why an edge into a queue is async whoever draws it.
    const [added] = connectCommands({ ...connection(), target: REGISTRY.get("queue.broker") });

    expect(added?.op === "addEdge" ? added.edge.mode : undefined).toBe("async");
  });

  it("falls back to sync when the target says nothing, or is not in the registry", () => {
    const [known] = connectCommands(connection());
    const [missing] = connectCommands({ ...connection(), target: undefined });

    expect(known?.op === "addEdge" ? known.edge.mode : undefined).toBe("sync");
    expect(missing?.op === "addEdge" ? missing.edge.mode : undefined).toBe("sync");
  });

  it("carries the target's port when the release named one, and omits it otherwise", () => {
    const [onDot] = connectCommands(connection({ port: "write" }));
    const [onFace] = connectCommands(connection());

    expect(onDot?.op === "addEdge" ? onDot.edge.to : undefined).toEqual({
      node: "db",
      port: "write",
    });
    expect(onFace?.op === "addEdge" ? onFace.edge.to : undefined).toEqual({ node: "db" });
  });

  it("always names the port it left by, which is what a side pin never was", () => {
    // The dot a drag starts on is geometry — a card draws its one out port on
    // every side. Dropping the side pin loses the geometry and nothing else.
    const [added] = connectCommands(connection({ side: "bottom" }));

    expect(added?.op === "addEdge" ? added.edge.from : undefined).toEqual({
      node: "api",
      port: "out",
    });
  });
});
