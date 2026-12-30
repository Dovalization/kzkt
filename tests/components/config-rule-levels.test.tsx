import "fake-indexeddb/auto";

import { useEffect } from "react";

import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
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
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

import { fromDesignDocument, toDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText, toDesignText } from "kzkt/design/format/text";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";

import { useAttempts } from "@/components/canvas/attempt-provider";
import { BottomPanel, BottomPanelProvider } from "@/components/canvas/bottom-panel";
import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { EdgeOverlayPanel } from "@/components/canvas/edge-panel-overlay";
import { Issues } from "@/components/canvas/inspector/node-status";
import { useInteractionStore } from "@/components/canvas/interaction-provider";
import { useIgnoredIssues, useIssues } from "@/components/canvas/issues-provider";
import { StatusBadgeTooltip } from "@/components/canvas/status-badge-tooltip";
import { StatusBar } from "@/components/canvas/status-bar";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

import type { RepositoryHome } from "@/app/scenes";
import type { InteractionStore } from "@/board/store";
import type { Design } from "kzkt/design/design";
import type { Issue } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";
import type { ReactNode } from "react";

/** `rules` in `kzkt.config.yaml` makes a rule an error, a warning or a note, and each surface shows it. */

/**
 * Three warnings: a store above 80% of its capacity, the same store on one replica, and a call with
 * no timeout. With no config file their order is that of the three ids.
 */
const CHECKOUT = `schema: kzkt/design@1
title: Checkout
nodes:
  shoppers:
    componentId: client
    label: Shoppers
    replicas: 1
  checkout:
    componentId: app-server
    label: Checkout API
    replicas: 6
  ledger:
    componentId: sql-store
    label: Order ledger
    replicas: 1
  payments:
    componentId: app-server
    label: Payments
    replicas: 4
edges:
  shoppers-checkout:
    from:
      nodeId: shoppers
    to:
      nodeId: checkout
    mode: sync
    fanout: 1
    timeoutMs: 2000
  checkout-ledger:
    from:
      nodeId: checkout
    to:
      nodeId: ledger
    mode: sync
    fanout: 1
    timeoutMs: 500
  checkout-payments:
    from:
      nodeId: checkout
    to:
      nodeId: payments
    mode: sync
    fanout: 1
workload:
  rps: 1700
  requestClasses:
    buy:
      label: Buy
      entryNodeId: shoppers
      traffic:
        share: 1
      kind: write
`;

/** The same design with a second store on one replica: one rule at two places. */
const TWO_STORES = CHECKOUT.replace(
  "  payments:\n    componentId: app-server",
  "  refunds:\n    componentId: sql-store\n    label: Refund ledger\n    replicas: 1\n  payments:\n    componentId: app-server",
).replace(
  "  checkout-payments:\n",
  "  checkout-refunds:\n    from:\n      nodeId: checkout\n    to:\n      nodeId: refunds\n    mode: sync\n    fanout: 1\n    timeoutMs: 500\n  checkout-payments:\n",
);

const CAPACITY = "Little capacity left";
const ONE_REPLICA = "Data on one replica";
const NO_TIMEOUT = "Call with no timeout";

const RAISED = "rules:\n  scale.little-capacity-left: error\n";
const RAISED_AND_LOWERED = `${RAISED}  call.without-timeout: note\n`;

const PANEL = (
  <BottomPanelProvider>
    <BottomPanel />
    <StatusBar />
  </BottomPanelProvider>
);

interface Project {
  design: Design;
  workload: WorkloadInput | undefined;
  config: string | undefined;
  shown?: ReactNode;
}

const openProject = async ({ design, workload, config, shown = PANEL }: Project) => {
  const home: RepositoryHome = {
    repositoryId: "local-levels",
    workspaceId: (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-"),
    designPath: "checkout.design.yaml",
    author: { name: "Ada", email: "ada@example.com" },
  };
  await initRepository(home.workspaceId, home.repositoryId);
  const text = toDesignText(toDesignDocument(design, workload));
  await writeFile(home.workspaceId, home.repositoryId, home.designPath, text);
  if (config !== undefined) {
    await writeFile(home.workspaceId, home.repositoryId, "kzkt.config.yaml", config);
  }
  const scene = {
    name: "design" as const,
    design: { id: "local-levels", design, workload, repository: home },
  };
  render(<CanvasProviders scene={scene}>{shown}</CanvasProviders>);
};

const openCheckout = (config: string | undefined, shown?: ReactNode, designText = CHECKOUT) => {
  const { document } = parseDesignText(designText);
  return openProject({
    design: fromDesignDocument(document),
    workload: toWorkload(document),
    config,
    ...(shown !== undefined && { shown }),
  });
};

/** The titles of the rows, from the first to the last. */
const readRowTitles = async (): Promise<(string | null)[]> => {
  await screen.findByRole("button", { name: NO_TIMEOUT });
  return screen
    .getAllByRole("button", {
      name: /^(Little capacity left|Data on one replica|Call with no timeout)$/,
    })
    .map((row) => row.textContent);
};

/** The icon of the level in a row: a cross in a circle for an error, a flag for a note. */
const findRowIcon = (title: string, icon: "circle-x" | "flag-triangle-right") =>
  screen.getByRole("button", { name: title }).parentElement?.querySelector(`svg.lucide-${icon}`);

const openCard = async (title: string) => {
  await userEvent.click(await screen.findByRole("button", { name: `Why ${title.toLowerCase()}` }));
  return screen.findByRole("dialog", { name: title });
};

const changedLine = () => screen.queryByText(/changed in/);

describe("a rule that the config file raises or lowers", () => {
  it("has its row where the file puts it, with the icon of an error or of a note", async () => {
    await openCheckout(RAISED_AND_LOWERED);
    await screen.findByText(/changed in/);

    expect(await readRowTitles()).toEqual([CAPACITY, ONE_REPLICA, NO_TIMEOUT]);
    expect(findRowIcon(CAPACITY, "circle-x")).toBeInTheDocument();
    expect(findRowIcon(NO_TIMEOUT, "flag-triangle-right")).toBeInTheDocument();
    expect(findRowIcon(ONE_REPLICA, "circle-x")).toBeNull();
    expect(findRowIcon(ONE_REPLICA, "flag-triangle-right")).toBeNull();
  });

  it("is a warning in the order of the ids with no config file", async () => {
    await openCheckout(undefined);

    expect(await readRowTitles()).toEqual([NO_TIMEOUT, CAPACITY, ONE_REPLICA]);
    expect(findRowIcon(CAPACITY, "circle-x")).toBeNull();
    expect(findRowIcon(NO_TIMEOUT, "flag-triangle-right")).toBeNull();
    expect(changedLine()).toBeNull();
  });

  it("is counted under the rows, before the group of the ignored ones", async () => {
    await openCheckout(`ignore:\n  - spof.single-instance-store\n${RAISED_AND_LOWERED}`);

    const line = await screen.findByText(/changed in/);
    expect(line).toHaveTextContent(/^2 rules changed in kzkt\.config\.yaml$/);
    const group = screen.getByRole("button", { name: "Ignored (1)" });
    expect(line.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const lastRow = screen.getByRole("button", { name: NO_TIMEOUT });
    expect(lastRow.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("is counted as one rule where the file changes one", async () => {
    await openCheckout(RAISED);

    expect(await screen.findByText(/changed in/)).toHaveTextContent(
      /^1 rule changed in kzkt\.config\.yaml$/,
    );
  });

  it("is counted once where the rule has two places", async () => {
    await openCheckout("rules:\n  spof.single-instance-store: error\n", undefined, TWO_STORES);

    const line = await screen.findByText(/changed in/);
    const row = screen.getByRole("button", { name: ONE_REPLICA }).parentElement;
    expect(row).toHaveTextContent(/2 nodes/);
    expect(line).toHaveTextContent(/^1 rule changed in kzkt\.config\.yaml$/);
  });

  it("counts as an error in the status bar, and a note counts with the warnings", async () => {
    await openCheckout(RAISED_AND_LOWERED);

    expect(
      await screen.findByRole("button", { name: "1 errors, 2 warnings — open Issues" }),
    ).toBeInTheDocument();
  });

  it("says on its card what the rule is, and a card of another rule says nothing", async () => {
    await openCheckout(RAISED_AND_LOWERED);
    await screen.findByText(/changed in/);

    const raised = await openCard(CAPACITY);
    expect(within(raised).getByText(/^Raised from/)).toHaveTextContent(
      /^Raised from a warning in kzkt\.config\.yaml$/,
    );
    await userEvent.keyboard("{Escape}");

    const lowered = await openCard(NO_TIMEOUT);
    expect(within(lowered).getByText(/^Lowered from/)).toHaveTextContent(
      /^Lowered from a warning in kzkt\.config\.yaml$/,
    );
    await userEvent.keyboard("{Escape}");

    const untouched = await openCard(ONE_REPLICA);
    expect(within(untouched).getByRole("heading", { name: "What it means" })).toBeInTheDocument();
    expect(within(untouched).queryByText(/kzkt\.config\.yaml/)).toBeNull();
  });
});

describe("a rule that the config file sets to what the rule is", () => {
  it("is as with no config file: no line under the rows, and nothing on its card", async () => {
    // The ignored rule shows that the file is read.
    await openCheckout(
      "ignore:\n  - spof.single-instance-store\nrules:\n  scale.little-capacity-left: warn\n",
    );
    await screen.findByRole("button", { name: "Ignored (1)" });

    expect(await readRowTitles()).toEqual([NO_TIMEOUT, CAPACITY]);
    expect(findRowIcon(CAPACITY, "circle-x")).toBeNull();
    expect(changedLine()).toBeNull();
    const card = await openCard(CAPACITY);
    expect(within(card).getByRole("heading", { name: "What it means" })).toBeInTheDocument();
    expect(within(card).queryByText(/kzkt\.config\.yaml/)).toBeNull();
  });
});

interface Held {
  interaction?: InteractionStore;
  issues?: Issue[];
  /** The rules that the config file switches off, which shows that the file is read. */
  ignoredIds?: ReadonlySet<string>;
  submit?: () => void;
}

const held: Held = {};
function Probe() {
  const interaction = useInteractionStore();
  const issues = useIssues();
  const { ruleIds } = useIgnoredIssues();
  const { submit } = useAttempts();
  useEffect(() => {
    held.interaction = interaction;
    held.issues = issues;
    held.ignoredIds = ruleIds;
    held.submit = submit;
  }, [interaction, issues, ruleIds, submit]);
  return null;
}

const SCREEN = { minX: 0, minY: 0, maxX: 10, maxY: 10 };

/** The panel of the first run of badges of the store, which holds the badge of its issue. */
const hoverLedgerBadge = async (config: string | undefined) => {
  await openCheckout(
    config,
    <>
      <Probe />
      <StatusBadgeTooltip hostRef={{ current: null }} />
    </>,
  );
  await new Promise((resolve) => setTimeout(resolve, 300));
  act(() => {
    held.interaction
      ?.getState()
      .setHovered({ kind: "badgeGroup", nodeId: "ledger", index: 0, screen: SCREEN });
  });
};

/** The panel of the mark of the call with no timeout. */
const hoverNoTimeoutMark = async (config: string | undefined) => {
  await openCheckout(
    config,
    <>
      <Probe />
      <EdgeOverlayPanel hostRef={{ current: null }} />
    </>,
  );
  await new Promise((resolve) => setTimeout(resolve, 300));
  act(() => {
    held.interaction?.getState().setHovered({
      kind: "edgeBadge",
      edgeId: "checkout-payments",
      badge: "issue",
      screen: SCREEN,
      panelSide: "top",
    });
  });
};

/** The title bar of the panel of a mark, found by the title in it. */
const getPanelBar = (title: string) =>
  screen.getByText(title).closest("[data-slot='panel-card-header']");

const ERROR_ICON = "svg.lucide-x";

describe("the mark of a rule that the config file raises", () => {
  it("on a node is that of the issue which the file makes the worst, with the icon of an error", async () => {
    await hoverLedgerBadge("rules:\n  spof.single-instance-store: error\n");

    await waitFor(() => {
      expect(getPanelBar(ONE_REPLICA)?.querySelector(ERROR_ICON)).not.toBeNull();
    });
    expect(screen.queryByText(CAPACITY)).toBeNull();
  });

  it("on a node is that of the first id with no config file, with no icon of an error", async () => {
    await hoverLedgerBadge(undefined);

    expect(await screen.findByText(CAPACITY)).toBeInTheDocument();
    expect(getPanelBar(CAPACITY)?.querySelector(ERROR_ICON)).toBeNull();
    expect(screen.queryByText(ONE_REPLICA)).toBeNull();
  });

  it("on a call has the icon of an error in its panel", async () => {
    await hoverNoTimeoutMark("rules:\n  call.without-timeout: error\n");

    await waitFor(() => {
      expect(getPanelBar(NO_TIMEOUT)?.querySelector(ERROR_ICON)).not.toBeNull();
    });
  });

  it("has a panel with no line about the file, on a node and on a call: the card has it", async () => {
    await hoverLedgerBadge("rules:\n  spof.single-instance-store: error\n");
    await waitFor(() => {
      expect(getPanelBar(ONE_REPLICA)?.querySelector(ERROR_ICON)).not.toBeNull();
    });
    expect(screen.queryByText(/^Raised from/)).toBeNull();
    cleanup();

    await hoverNoTimeoutMark("rules:\n  call.without-timeout: error\n");
    await waitFor(() => {
      expect(getPanelBar(NO_TIMEOUT)?.querySelector(ERROR_ICON)).not.toBeNull();
    });
    expect(screen.queryByText(/^Raised from/)).toBeNull();
  });
});

/** The issues of the store as its inspector shows them: the count, with the icon of the worst. */
function LedgerIssues() {
  const issues = useIssues().filter((issue) =>
    issue.subjects.some((subject) => subject.id === "ledger"),
  );
  return (
    <div data-testid="ledger-status">
      <Issues issues={issues} at={{ kind: "node", id: "ledger" }} />
    </div>
  );
}

describe("the status of a node in the inspector", () => {
  it("has the icon of an error where the file raises a rule of the node", async () => {
    await openCheckout("rules:\n  spof.single-instance-store: error\n", <LedgerIssues />);

    const status = await screen.findByTestId("ledger-status");
    await waitFor(() => {
      expect(status.querySelector("svg.lucide-circle-x")).not.toBeNull();
    });
    expect(within(status).getByRole("button", { name: "2 issues" })).toBeInTheDocument();
  });

  it("has no icon of an error with no config file", async () => {
    await openCheckout(undefined, <LedgerIssues />);

    const status = await screen.findByTestId("ledger-status");
    expect(await within(status).findByRole("button", { name: "2 issues" })).toBeInTheDocument();
    expect(status.querySelector("svg.lucide-circle-x")).toBeNull();
  });
});

describe("a `rules` list that the board cannot take as it is", () => {
  it("changes no rule for a word that is none of the three, and says why", async () => {
    await openCheckout("rules:\n  scale.little-capacity-left: off\n");

    const reason = (await screen.findByText(/reports and never blocks/)).closest("p");
    expect(reason).toHaveTextContent(/off`? is not `?error`?, `?warn`? or `?note`?\./);
    expect(reason).toHaveTextContent(
      /^kzkt\.config\.yaml: .* No rule is switched off or changed on the board until the file is fixed\.$/,
    );
    expect(await readRowTitles()).toEqual([NO_TIMEOUT, CAPACITY, ONE_REPLICA]);
    expect(changedLine()).toBeNull();
  });

  it("takes an old id under its new name, and says so", async () => {
    await openCheckout("rules:\n  service.blocked-not-busy: error\n");

    const notice = await screen.findByText(/Change the name in the file\./);
    expect(notice.closest("p")).toHaveTextContent(
      "kzkt.config.yaml: service.blocked-not-busy is now service.thread-pool-full. Change the name in the file.",
    );
  });
});

describe("a scenario", () => {
  const SCENARIO_ID = "checkout.fan-out";
  const RETRIES = "retry.without-timeout";
  /** A rule that the file switches off. The board has it once the file is read. */
  const READ_MARK = "spof.single-instance-store";

  /** The level of the scenario's own issue once the issues are shown, with and without its tag. */
  const readLevel = async (isScenario: boolean) => {
    const scenario = buildScenarioRegistry().get(SCENARIO_ID);
    if (!scenario) throw new Error(`the corpus should carry ${SCENARIO_ID}`);
    await openProject({
      design: {
        ...buildScenarioStarterDesign(scenario),
        scenarioId: isScenario ? SCENARIO_ID : undefined,
      },
      workload: scenario.workload,
      config: `ignore:\n  - ${READ_MARK}\nrules:\n  ${RETRIES}: error\n`,
      shown: <Probe />,
    });
    await waitFor(() => {
      expect(held.ignoredIds?.has(READ_MARK)).toBe(true);
    });
    act(() => {
      held.submit?.();
    });
    const issue = held.issues?.find(({ ruleId }) => ruleId === RETRIES);
    return issue && { severity: issue.severity, ruleSeverity: issue.ruleSeverity };
  };

  it("keeps each issue at what its rule says, where the same design with no tag takes the file", async () => {
    expect(await readLevel(false)).toEqual({ severity: "error", ruleSeverity: "warn" });
  });

  it("reads no level", async () => {
    expect(await readLevel(true)).toEqual({ severity: "warn", ruleSeverity: undefined });
  });
});
