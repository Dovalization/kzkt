import { findRemainingFailure } from "kzkt/design/fix-proof";
import { describe, expect, it } from "vitest";

import type { Design } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";
import type { SolveResult } from "kzkt/simulation/output";

const design: Design = {
  title: "Requests that send a message",
  nodes: [
    { id: "api", componentId: "app-server", replicas: 2 },
    { id: "queue", componentId: "queue", replicas: 1 },
  ],
  edges: [
    { id: "api-queue", from: { nodeId: "api" }, to: { nodeId: "queue" }, mode: "async", fanout: 1 },
  ],
};

interface Figures {
  requestsFailed: number;
  apiRefused: number;
  messagesSentRps: number;
  messagesLost: number;
}

/** Only the figures that the proof reads. */
const solveOf = ({ requestsFailed, apiRefused, messagesSentRps, messagesLost }: Figures) =>
  ({
    system: { errorRate: requestsFailed },
    nodes: {
      api: {
        offeredRps: 1000,
        loadStatus: apiRefused > 0 ? "saturated" : "healthy",
        errorBreakdown: { nodeErrorRate: apiRefused },
      },
      queue: {
        offeredRps: messagesSentRps,
        loadStatus: "saturated",
        errorBreakdown: { nodeErrorRate: messagesLost },
      },
    },
    edges: {
      "api-queue": { baseRps: messagesSentRps, errorRate: messagesLost, timeoutRate: 0 },
    },
  }) as unknown as SolveResult;

const MORE_API: readonly Command[] = [{ op: "setReplicas", nodeId: "api", replicas: 4 }];
const FINDING = { subjects: [{ kind: "node" as const, id: "api" }] };
const BEFORE = solveOf({
  requestsFailed: 0.3,
  apiRefused: 0.3,
  messagesSentRps: 700,
  messagesLost: 0.2,
});

describe("a count fix that moves the failure to the messages", () => {
  it("stays where the requests pass the line and more messages are delivered", () => {
    // 560 messages a second delivered before, and 700 after.
    const after = solveOf({
      requestsFailed: 0.001,
      apiRefused: 0,
      messagesSentRps: 1000,
      messagesLost: 0.3,
    });

    expect(
      findRemainingFailure(
        FINDING,
        MORE_API,
        { design, solution: BEFORE },
        { design, solution: after },
      ),
    ).toBeUndefined();
  });

  it("goes where fewer messages are delivered", () => {
    // 560 messages a second delivered before, and 500 after.
    const after = solveOf({
      requestsFailed: 0.001,
      apiRefused: 0,
      messagesSentRps: 1000,
      messagesLost: 0.5,
    });

    expect(
      findRemainingFailure(
        FINDING,
        MORE_API,
        { design, solution: BEFORE },
        { design, solution: after },
      ),
    ).toEqual({ subject: { kind: "node", id: "queue" }, share: 0.5, of: "messages" });
  });
});
