import { useEffect } from "react";

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesignStore } from "@/components/canvas/design-provider";
import { Issues } from "@/components/canvas/inspector/node-status";
import { useIssues } from "@/components/canvas/issues-provider";

import type { CanvasScene } from "@/app/scenes";
import type { DesignStore } from "@/design/store";

/** One store with one replica, so one issue with a fix. */
const oneReplicaStore: CanvasScene = {
  name: "design",
  design: {
    id: "design-id",
    design: {
      title: "One store",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "db", componentId: "sql-store", replicas: 1 },
      ],
      edges: [
        { id: "in", from: { nodeId: "client" }, to: { nodeId: "db" }, mode: "sync", fanout: 1 },
      ],
      layout: { client: { x: 0, y: 0 }, db: { x: 300, y: 0 } },
    },
    workload: {
      rps: 10,
      requestClasses: [
        { id: "read", label: "Read", kind: "read", entryNodeId: "client", traffic: { share: 1 } },
      ],
    },
  },
};

const tap: { design?: DesignStore } = {};

/** The issues of the node, as the status section of the inspector counts them. */
function NodeIssues() {
  const design = useDesignStore();
  const issues = useIssues();

  useEffect(() => {
    tap.design = design;
  }, [design]);

  return <Issues issues={issues} at={{ kind: "node", id: "db" }} />;
}

const replicasOfStore = () =>
  tap.design?.getState().design.nodes.find((node) => node.id === "db")?.replicas;

describe("the explanation of an issue, opened from the issues of a node", () => {
  it("previews the fix and applies it, with the row still there to hold the preview", async () => {
    const user = userEvent.setup();
    render(
      <CanvasProviders scene={oneReplicaStore}>
        <NodeIssues />
      </CanvasProviders>,
    );

    await user.click(await screen.findByRole("button", { name: "1 issue" }));
    await user.click(await screen.findByRole("button", { name: /^Why data on one replica/i }));
    await user.click(await screen.findByRole("button", { name: "Preview fix" }));
    await user.click(await screen.findByRole("button", { name: /^Apply/ }));

    await waitFor(() => {
      expect(replicasOfStore()).toBeGreaterThan(1);
    });
  });
});
