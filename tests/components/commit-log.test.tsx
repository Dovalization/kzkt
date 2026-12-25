import "fake-indexeddb/auto";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { formatLatency } from "kzkt/simulation/figure-format";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it, vi } from "vitest";

import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

const WORKSPACE_ID = "commit-log-unreadable";
const REPOSITORY_ID = "local-home";
const DESIGN_PATH = "checkout.design.yaml";

vi.mock("@/components/canvas/design-provider", () => ({
  useRepositoryBinding: () => ({
    home: { workspaceId: WORKSPACE_ID, repositoryId: REPOSITORY_ID, designPath: DESIGN_PATH },
    snapshot: { head: "unread" },
  }),
}));

vi.mock("@/components/canvas/solution-provider", () => ({
  useSolveInput: () => ({ workload: buildDefaultWorkload("client"), trafficFactor: 1 }),
}));

import { CommitLog } from "@/components/canvas/commit-log";
import { buildDesignFile } from "@/components/canvas/design-file";
import { components, registryVersion } from "@/components/canvas/registry";
import { commit } from "@/workspace/storage/history";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

describe("a commit whose design file does not parse", () => {
  it("says why this version cannot read it", async () => {
    await initRepository(WORKSPACE_ID, REPOSITORY_ID);
    await writeFile(WORKSPACE_ID, REPOSITORY_ID, DESIGN_PATH, "schema: sdc/design@1\n");
    await commit(WORKSPACE_ID, REPOSITORY_ID, "Add checkout", {
      name: "Ada",
      email: "ada@example.com",
    });

    render(<CommitLog />);
    await userEvent.click(await screen.findByRole("button", { name: /Add checkout/ }));

    expect(
      await screen.findByText(
        /This version cannot read the file that commit holds: .*from before kzkt\/design@1/,
      ),
    ).toBeVisible();
  });
});

describe("a commit solved for its figures", () => {
  const design: Design = {
    title: "Reads",
    nodes: [
      { id: "client", componentId: "client", replicas: 1, params: {} },
      { id: "api", componentId: "app-server", replicas: 2, params: {} },
    ],
    edges: [
      {
        id: "client-api",
        from: { nodeId: "client" },
        to: { nodeId: "api" },
        mode: "sync",
        fanout: 1,
        carries: ["read"],
      },
    ],
  };
  const committedWorkload: WorkloadInput = {
    rps: 2000,
    requestClasses: [{ id: "read", label: "Reads", entryNodeId: "client", traffic: { share: 1 } }],
  };
  const formatP99 = (workload: WorkloadInput): string =>
    formatLatency(solve({ design, workload, registryVersion }, { components }).system.p99);

  it("uses the workload in that commit's file, not today's", async () => {
    const committedP99 = formatP99(committedWorkload);
    expect(committedP99).not.toBe(formatP99(buildDefaultWorkload("client")));

    await initRepository(WORKSPACE_ID, REPOSITORY_ID);
    await writeFile(
      WORKSPACE_ID,
      REPOSITORY_ID,
      DESIGN_PATH,
      buildDesignFile(design, committedWorkload),
    );
    await commit(WORKSPACE_ID, REPOSITORY_ID, "Add reads", {
      name: "Ada",
      email: "ada@example.com",
    });

    render(<CommitLog />);
    await userEvent.click(await screen.findByRole("button", { name: /Add reads/ }));

    expect(await screen.findByText(committedP99)).toBeVisible();
  });
});
