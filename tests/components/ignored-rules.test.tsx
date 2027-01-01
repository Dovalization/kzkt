import "fake-indexeddb/auto";

import { useEffect } from "react";

import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const router = {
  push: () => {},
  replace: () => {},
  refresh: () => {},
  back: () => {},
  forward: () => {},
  prefetch: () => {},
};
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { readFileSync } from "node:fs";

import { BottomPanel, BottomPanelProvider } from "@/components/canvas/bottom-panel";
import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useInteractionStore } from "@/components/canvas/interaction-provider";
import { StatusBadgeTooltip } from "@/components/canvas/status-badge-tooltip";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

import type { RepositoryHome } from "@/app/scenes";
import type { InteractionStore } from "@/board/store";
import type { ReactNode } from "react";

/** A project switches rules off in `kzkt.config.yaml`, and the Issues panel respects it. */

/** With no timeout on a call, the template has one issue: "Call with no timeout". */
const TEMPLATE = readFileSync("designs-template/shop.design.yaml", "utf8").replaceAll(
  /^ {4}timeoutMs: \d+\n/gm,
  "",
);
const TITLE = "Call with no timeout";

/** The one call of the file with a key that nothing reads. */
const WITH_UNREAD_KEY = TEMPLATE.replace(
  "      nodeId: edge\n    mode: sync\n",
  "      nodeId: edge\n    mode: sync\n    retries: 3\n",
);

const openProject = async (
  text: string,
  config: string | undefined,
  shown: ReactNode = (
    <BottomPanelProvider>
      <BottomPanel />
    </BottomPanelProvider>
  ),
) => {
  const home: RepositoryHome = {
    repositoryId: "local-ignored",
    workspaceId: (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-"),
    designPath: "shop.design.yaml",
    author: { name: "Ada", email: "ada@example.com" },
  };
  await initRepository(home.workspaceId, home.repositoryId);
  await writeFile(home.workspaceId, home.repositoryId, home.designPath, text);
  if (config !== undefined) {
    await writeFile(home.workspaceId, home.repositoryId, "kzkt.config.yaml", config);
  }
  const { document } = parseDesignText(text);
  const scene = {
    name: "design" as const,
    design: {
      id: "local-ignored",
      design: fromDesignDocument(document),
      workload: toWorkload(document),
      repository: home,
    },
  };
  render(<CanvasProviders scene={scene}>{shown}</CanvasProviders>);
};

const issueRow = () => screen.queryByRole("button", { name: TITLE });
const ignoredGroup = () => screen.queryByRole("button", { name: /^Ignored \(/ });
const issuesTab = () => screen.getByRole("tab", { name: /^Issues/ });

describe("a rule that the project switches off", () => {
  it("counts nowhere, and waits in a closed group", async () => {
    const user = userEvent.setup();
    await openProject(TEMPLATE, "ignore:\n  - call.without-timeout\n");

    const group = await screen.findByRole("button", { name: "Ignored (1)" });
    expect(group).toHaveAttribute("aria-expanded", "false");
    expect(issueRow()).toBeNull();
    expect(issuesTab()).toHaveTextContent(/^Issues$/);
    expect(screen.getByText("No issues at the current traffic.")).toBeInTheDocument();

    await user.click(group);

    expect(issueRow()).toBeInTheDocument();
    expect(screen.getByText(/switches these off/)).toHaveTextContent(
      "kzkt.config.yaml switches these off. To switch one on again, remove its rule from the ignore list.",
    );
  });

  it("is an issue as before with no config file", async () => {
    await openProject(TEMPLATE, undefined);

    expect(await screen.findByRole("button", { name: TITLE })).toBeInTheDocument();
    expect(issuesTab()).toHaveTextContent("Issues1");
    expect(ignoredGroup()).toBeNull();
  });

  it("can be a note about the file", async () => {
    const user = userEvent.setup();
    await openProject(WITH_UNREAD_KEY, "ignore:\n  - file.unread-key\n  - call.without-timeout\n");

    await user.click(await screen.findByRole("button", { name: "Ignored (2)" }));

    expect(screen.getByText("“retries” has no effect")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "File" })).toBeNull();
    expect(issuesTab()).toHaveTextContent(/^Issues$/);
  });
});

describe("a config file that the board cannot take as it is", () => {
  it("switches off nothing for an unknown key, and says why", async () => {
    await openProject(TEMPLATE, "ignored:\n  - call.without-timeout\n");

    const reason = await screen.findByText(/which this build does not read/);
    expect(reason.closest("p")).toHaveTextContent(
      /^kzkt\.config\.yaml sets ignored, .* No rule is switched off or changed on the board until the file is fixed\.$/,
    );
    expect(issueRow()).toBeInTheDocument();
    expect(ignoredGroup()).toBeNull();
  });

  it("takes an old id under its new name, and says so", async () => {
    await openProject(TEMPLATE, "ignore:\n  - service.blocked-not-busy\n");

    const notice = await screen.findByText(/Change the name in the file\./);
    expect(notice.closest("p")).toHaveTextContent(
      "kzkt.config.yaml: service.blocked-not-busy is now service.thread-pool-full. Change the name in the file.",
    );
  });
});

describe("the fix of an ignored issue", () => {
  /** The words of the preview, from a board with and without the rule switched off. */
  const readPreview = async (config: string | undefined) => {
    const user = userEvent.setup();
    await openProject(TEMPLATE, config);
    if (config !== undefined) {
      await user.click(await screen.findByRole("button", { name: /^Ignored \(/ }));
    }
    await user.click(await screen.findByRole("button", { name: `Why ${TITLE.toLowerCase()}` }));
    const popover = await screen.findByRole("dialog", { name: TITLE });
    await user.click(within(popover).getByRole("button", { name: "Preview fix" }));
    const apply = await screen.findByRole("button", { name: /^Apply/ });
    const preview = apply.closest("[role='dialog'], [role='alertdialog']");
    if (preview === null) throw new Error("The preview is not a window.");
    return preview.textContent;
  };

  it("says what the fix does as it does for an issue that counts", async () => {
    const counted = await readPreview(undefined);
    cleanup();
    const ignored = await readPreview("ignore:\n  - call.without-timeout\n");

    expect(ignored).toBe(counted);
  });
});

const held: { interaction?: InteractionStore } = {};
function Probe() {
  const interaction = useInteractionStore();
  useEffect(() => {
    held.interaction = interaction;
  }, [interaction]);
  return null;
}

describe("a node that fails because of an ignored cause", () => {
  it("still names the cause in the panel of its mark, and says that it is ignored", async () => {
    // A store with one replica that the traffic overloads: the shoppers fail because of it.
    const busy = TEMPLATE.replace("rps: 400", "rps: 9000");
    await openProject(
      busy,
      "ignore:\n  - capacity.at-limit\n  - scale.fixed-fleet-saturated\n",
      <>
        <Probe />
        <StatusBadgeTooltip hostRef={{ current: null }} />
      </>,
    );
    await new Promise((resolve) => setTimeout(resolve, 300));

    act(() => {
      held.interaction?.getState().setHovered({
        kind: "badgeGroup",
        nodeId: "client",
        index: 0,
        screen: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
      });
    });

    const causes = await screen.findAllByText(/^Issue:/);
    expect(causes.map((cause) => cause.textContent)).toContain(
      "Issue: Full, with no autoscaling (ignored)",
    );
  });
});

/** A call that does not wait, into a node that is too small, beside a call that waits. */
const CALLED = `schema: kzkt/design@1
title: t
nodes:
  client:
    componentId: client
    replicas: 1
  api:
    componentId: app-server
    replicas: 30
  worker:
    componentId: app-server
    replicas: 1
edges:
  c-api:
    from: { nodeId: client }
    to: { nodeId: api }
    mode: sync
    fanout: 1
    timeoutMs: 2000
  api-worker:
    from: { nodeId: api }
    to: { nodeId: worker }
    mode: async
    fanout: 1
  client-worker:
    from: { nodeId: client }
    to: { nodeId: worker }
    mode: sync
    fanout: 1
    timeoutMs: 2000
workload:
  rps: 5000
  requestClasses:
    all:
      label: All
      entryNodeId: client
      traffic:
        share: 1
      kind: read
`;

describe("a sharper rule that the project switches off", () => {
  it("covers only its own place, so the issue of the called node is on the board too", async () => {
    await openProject(CALLED, "ignore:\n  - async.silent-loss\n");

    expect(
      await screen.findByRole("button", { name: "Full, with no autoscaling" }),
    ).toBeInTheDocument();
    expect(ignoredGroup()).toHaveTextContent("Ignored (1)");
  });
});
