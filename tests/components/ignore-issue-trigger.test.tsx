import "fake-indexeddb/auto";

import { useEffect } from "react";

import { act, render, screen, waitFor, within } from "@testing-library/react";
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
import { EdgeOverlayPanel } from "@/components/canvas/edge-panel-overlay";
import { Issues } from "@/components/canvas/inspector/node-status";
import { useInteractionStore } from "@/components/canvas/interaction-provider";
import { useIssues } from "@/components/canvas/issues-provider";
import { StatusBadgeTooltip } from "@/components/canvas/status-badge-tooltip";
import { Toaster } from "@/components/ui/toast";
import { initRepository, readFile, writeFile } from "@/workspace/storage/working-tree";

import type { RepositoryHome } from "@/app/scenes";
import type { KeptMark } from "@/board/hovered";
import type { InteractionStore } from "@/board/store";

/** A person switches a rule off and on again from the Issues panel, and the design keeps it. */

/** With no timeout on a call, the template has one issue on four calls. */
const TEMPLATE = readFileSync("designs-template/shop.design.yaml", "utf8").replaceAll(
  /^ {4}timeoutMs: \d+\n/gm,
  "",
);
const TITLE = "Call with no timeout";

const held: { interaction?: InteractionStore } = {};
/** Holds the store of the pointer, as the board does that opens a mark's panel. */
function MarkPanels() {
  const interaction = useInteractionStore();
  useEffect(() => {
    held.interaction = interaction;
  }, [interaction]);
  return (
    <>
      <StatusBadgeTooltip hostRef={{ current: null }} />
      <EdgeOverlayPanel hostRef={{ current: null }} />
    </>
  );
}

/** The issues of one call, as the inspector lists them. */
function CallIssues() {
  const at = { kind: "edge", id: "api-catalogue" } as const;
  const issues = useIssues().filter(({ subjects }) => subjects.some(({ id }) => id === at.id));
  return issues.length === 0 ? null : <Issues issues={issues} at={at} />;
}

/** `shows` is what the test waits for: the row of the issue, or the closed group. */
const openFile = async (text: string, shows: string = TITLE) => {
  const home: RepositoryHome = {
    repositoryId: "local-switch",
    workspaceId: (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-"),
    designPath: "shop.design.yaml",
    author: { name: "Ada", email: "ada@example.com" },
  };
  await initRepository(home.workspaceId, home.repositoryId);
  await writeFile(home.workspaceId, home.repositoryId, home.designPath, text);
  const { document } = parseDesignText(text);
  render(
    <>
      <CanvasProviders
        scene={{
          name: "design",
          design: {
            id: "local-switch",
            design: fromDesignDocument(document),
            workload: toWorkload(document),
            repository: home,
          },
        }}
      >
        <BottomPanelProvider>
          <BottomPanel />
        </BottomPanelProvider>
        <MarkPanels />
        <div data-testid="inspector">
          <CallIssues />
        </div>
      </CanvasProviders>
      <Toaster />
    </>,
  );
  await screen.findByRole("button", { name: shows });
  return async () => (await readFile(home.workspaceId, home.repositoryId, home.designPath)) ?? "";
};

const openCard = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole("button", { name: `Why ${TITLE.toLowerCase()}` }));
  return await screen.findByRole("dialog", { name: TITLE });
};

const issuesTab = () => screen.getByRole("tab", { name: /^Issues/ });

const TRIGGER = `Ignore ${TITLE.toLowerCase()}`;
const AT_CACHE = `${TRIGGER} at Shop API → Catalogue cache`;

/** Presses a trigger and returns its menu. */
const openMenu = async (user: ReturnType<typeof userEvent.setup>, trigger: HTMLElement) => {
  await user.click(trigger);
  return await screen.findByRole("menu");
};

const listEntries = (menu: HTMLElement) =>
  within(menu)
    .getAllByRole("menuitem")
    .map((entry) => entry.textContent);

describe("the ignore trigger of an issue", () => {
  it("offers the single calls or the whole design where its line shows no call", async () => {
    const user = userEvent.setup();
    await openFile(TEMPLATE);

    const menu = await openMenu(user, screen.getByRole("button", { name: TRIGGER }));

    expect(listEntries(menu)).toEqual([
      "Choose single callsOpens the 4 calls in the list",
      "Ignore for this designAll 4 calls, and any new one",
    ]);
    expect(menu).toHaveTextContent(
      "Saved with the design. A check of the design does not fail for it.",
    );

    await user.click(within(menu).getByRole("menuitem", { name: "Choose single calls" }));

    expect(await screen.findByRole("button", { name: AT_CACHE })).toBeInTheDocument();
  });

  it("switches one call off, and the group takes it back", async () => {
    const user = userEvent.setup();
    const readDisk = await openFile(TEMPLATE);
    await user.click(screen.getByRole("button", { name: /^4 calls:/ }));
    const menu = await openMenu(user, screen.getByRole("button", { name: AT_CACHE }));
    expect(listEntries(menu)).toEqual([
      "Ignore for this callShop API → Catalogue cache",
      "Ignore for this designAll 4 calls, and any new one",
    ]);

    await user.click(within(menu).getByRole("menuitem", { name: "Ignore for this call" }));

    expect(await screen.findByRole("button", { name: /^3 calls:/ })).toBeInTheDocument();
    expect(issuesTab()).toHaveFocus();
    await waitFor(async () => {
      expect(await readDisk()).toContain("    at: api-catalogue\n");
    });
    await user.click(screen.getByRole("button", { name: "Ignored (1)" }));
    expect(screen.getByText("this call")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", {
        name: "Stop ignoring call with no timeout at Shop API → Catalogue cache",
      }),
    );

    expect(await screen.findByRole("button", { name: /^4 calls:/ })).toBeInTheDocument();
    expect(issuesTab()).toHaveFocus();
    await waitFor(async () => {
      expect(await readDisk()).not.toContain("ignore:");
    });
  });

  it("switches the rule off for the design, and Undo takes it back", async () => {
    const user = userEvent.setup();
    const readDisk = await openFile(TEMPLATE);
    const menu = await openMenu(user, screen.getByRole("button", { name: TRIGGER }));

    await user.click(within(menu).getByRole("menuitem", { name: "Ignore for this design" }));

    const group = await screen.findByRole("button", { name: "Ignored (1)" });
    expect(issuesTab()).toHaveTextContent(/^Issues$/);
    await waitFor(async () => {
      expect(await readDisk()).toContain("ignore:\n  - call.without-timeout\n");
    });
    await user.click(group);
    expect(screen.getByText("whole design")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Undo" }));

    expect(await screen.findByRole("button", { name: /^4 calls:/ })).toBeInTheDocument();
    expect(issuesTab()).toHaveTextContent("Issues1");
  });

  it("stands at the top of the card, which has no other switch", async () => {
    const user = userEvent.setup();
    await openFile(TEMPLATE);

    const card = await openCard(user);

    expect(within(card).getAllByRole("button", { name: /^Ignore / })).toHaveLength(1);
    const menu = await openMenu(user, within(card).getByRole("button", { name: TRIGGER }));
    expect(listEntries(menu)[0]).toBe("Choose single callsOpens the 4 calls in the list");
  });

  it("leaves the focus on the line's count when the calls are opened from the card", async () => {
    const user = userEvent.setup();
    await openFile(TEMPLATE);
    const card = await openCard(user);
    const menu = await openMenu(user, within(card).getByRole("button", { name: TRIGGER }));

    await user.click(within(menu).getByRole("menuitem", { name: "Choose single calls" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /^4 calls:/ })).toHaveFocus();
    });
    expect(screen.getByRole("button", { name: AT_CACHE })).toBeInTheDocument();
  });

  it("names the call of the list in the inspector", async () => {
    const user = userEvent.setup();
    const readDisk = await openFile(TEMPLATE);
    const inspector = screen.getByTestId("inspector");
    await user.click(within(inspector).getByRole("button", { name: "1 issue" }));
    const list = await screen.findByRole("dialog", { name: /issue/i });

    const menu = await openMenu(user, within(list).getByRole("button", { name: AT_CACHE }));
    await user.click(within(menu).getByRole("menuitem", { name: "Ignore for this call" }));

    await waitFor(async () => {
      expect(await readDisk()).toContain("    at: api-catalogue\n");
    });
  });

  it("names the one call of an issue, and says what the design covers besides", async () => {
    const user = userEvent.setup();
    const oneCall = readFileSync("designs-template/shop.design.yaml", "utf8").replace(
      "    timeoutMs: 250\n",
      "",
    );
    await openFile(oneCall);

    const menu = await openMenu(user, screen.getByRole("button", { name: AT_CACHE }));

    expect(listEntries(menu)).toEqual([
      "Ignore for this callShop API → Catalogue cache",
      "Ignore for this designEvery call, and any new one",
    ]);
  });

  it("is not on a switched-off issue, nor on one of the config file", async () => {
    const user = userEvent.setup();
    const written = TEMPLATE.replace(
      "title: A small shop\n",
      "$&ignore:\n  - call.without-timeout\n",
    ).replace("kzkt/design@1", "kzkt/design@2");
    await openFile(written, "Ignored (1)");
    await user.click(screen.getByRole("button", { name: "Ignored (1)" }));

    const card = await openCard(user);

    expect(within(card).queryByRole("button", { name: /^Ignore / })).toBeNull();
  });
});

const MARK = { minX: 0, minY: 0, maxX: 10, maxY: 10 };

const keep = (mark: KeptMark["mark"], badge?: string) => {
  act(() => {
    const kept = { mark, isFromKeyboard: false };
    held.interaction?.getState().setKept(badge === undefined ? kept : { ...kept, badge });
  });
};

describe("the ignore trigger in the panel of a mark", () => {
  it("switches the rule off for the call, and closes the panel", async () => {
    const user = userEvent.setup();
    const readDisk = await openFile(TEMPLATE);
    const edgeId = "api-catalogue";
    keep({ kind: "edgeBadge", edgeId, badge: "issue", screen: MARK, panelSide: "top" });
    const panel = await screen.findByRole("dialog", { name: TITLE });

    const menu = await openMenu(user, within(panel).getByRole("button", { name: AT_CACHE }));
    await user.click(within(menu).getByRole("menuitem", { name: "Ignore for this call" }));

    expect(held.interaction?.getState().kept).toBeUndefined();
    await waitFor(async () => {
      expect(await readDisk()).toContain("    at: api-catalogue\n");
    });
  });

  it("switches the rule of a node's badge off for the node", async () => {
    const user = userEvent.setup();
    const readDisk = await openFile(TEMPLATE.replace("rps: 400", "rps: 9000"));
    const mark = { kind: "badgeGroup" as const, nodeId: "orders", index: 0, screen: MARK };
    keep(mark, "Node at its limit");

    const panel = await screen.findByRole("dialog", { name: "Node at its limit" });
    const trigger = within(panel).getByRole("button", {
      name: "Ignore node at its limit at Orders",
    });
    const menu = await openMenu(user, trigger);
    await user.click(within(menu).getByRole("menuitem", { name: "Ignore for this node" }));

    expect(held.interaction?.getState().kept).toBeUndefined();
    await waitFor(async () => {
      expect(await readDisk()).toContain("    at: orders\n");
    });
  });
});
