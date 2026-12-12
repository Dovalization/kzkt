import "fake-indexeddb/auto";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it, vi } from "vitest";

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
  useSolveInput: () => ({ workload: buildDefaultWorkload(""), trafficFactor: 1 }),
}));

import { CommitLog } from "@/components/canvas/commit-log";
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
