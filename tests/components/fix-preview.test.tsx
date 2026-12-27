import { useEffect } from "react";

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import {
  buildComponentRegistry,
  buildRuleRegistry,
  buildScenarioRegistry,
} from "kzkt/registry/loader";
import { hasChangeFix } from "kzkt/registry/rule";
import { listFigureMoves } from "kzkt/simulation/figure-moves";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { useFindings } from "@/components/canvas/findings-provider";
import { listSubjectChanges } from "@/components/canvas/fix-changes";
import { findFixMessage, type FixEffects, readApplyTone } from "@/components/canvas/fix-message";
import { FixPreview } from "@/components/canvas/fix-preview";
import { useInteraction, useInteractionStore } from "@/components/canvas/interaction-provider";
import { useSolveInput } from "@/components/canvas/solution-provider";

import type { Design } from "kzkt/design/design";
import type { Finding, SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

/** What the preview of a fix says: what changes and where, what the design does, and what is wrong. */

const components = buildComponentRegistry();
const rules = buildRuleRegistry().filter(hasChangeFix);

const FULL_TARGET = "scale.fixed-fleet-saturated";
const ONE_REPLICA = "spof.single-instance-store";

interface FixOfProps {
  ruleId: string;
  trafficFactor: number;
}

function FixOf({ ruleId, trafficFactor }: FixOfProps) {
  const interaction = useInteractionStore();
  useEffect(() => {
    interaction.getState().setTrafficFactor(trafficFactor);
  }, [interaction, trafficFactor]);
  const isSolved = useSolveInput().trafficFactor === trafficFactor;
  const finding = useFindings().find((each) => each.ruleId === ruleId);
  const rule = rules.find((each) => each.id === ruleId);
  const design = useDesign((state) => JSON.stringify(state.design));
  const selection = useInteraction((state) => state.selection);

  return (
    <>
      <output aria-label="design">{design}</output>
      <output aria-label="selected">{[...selection.nodes, ...selection.edges].join(" ")}</output>
      {isSolved && finding && rule && <FixPreview finding={finding} rule={rule} />}
    </>
  );
}

const openPreview = async (
  design: Design,
  workload: WorkloadInput,
  { ruleId, trafficFactor }: FixOfProps,
): Promise<HTMLElement> => {
  render(
    <CanvasProviders scene={{ name: "design", design: { id: "design-id", design, workload } }}>
      <FixOf ruleId={ruleId} trafficFactor={trafficFactor} />
    </CanvasProviders>,
  );
  await userEvent.click(await screen.findByRole("button", { name: "Preview fix" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("button", { name: /^(Apply|Show)/ });
  return dialog;
};

const asIs = (design: Design): Design => design;

const withOneReplicaEach = (design: Design): Design => ({
  ...design,
  nodes: design.nodes.map((node) => ({ ...node, replicas: 1, autoscale: undefined })),
});

/** The starter with no timeout on a call: the fixes of a full node need a wait that nothing limits. */
const withoutTimeouts = (design: Design): Design => ({
  ...design,
  edges: design.edges.map(({ timeoutMs, ...edge }) => edge),
});

const openStarter = async (starterId: string, fix: FixOfProps, change = asIs) => {
  const scenario = buildScenarioRegistry().get(starterId);
  if (!scenario) throw new Error(`the registry should carry ${starterId}`);
  // Without its scenario, or the design is an attempt and holds its issues back.
  const design = { ...buildScenarioStarterDesign(scenario), scenarioId: undefined };
  return openPreview(change(withoutTimeouts(design)), scenario.workload, fix);
};

describe("what a fix does to the issue of its window", () => {
  it("clears the issue of the node that it makes larger, and names the node that is full next", async () => {
    const dialog = await openStarter(
      "feed.read-path",
      { ruleId: FULL_TARGET, trafficFactor: 4 },
      withOneReplicaEach,
    );

    expect(dialog).toHaveTextContent(
      "Author profiles is full nextIt then refuses ≈40% of its requests. This adds 2 issues.",
    );
    expect(dialog).toHaveTextContent(/Issue cleared/);
    expect(within(dialog).getByRole("button", { name: "Apply anyway" })).toBeInTheDocument();
  });

  it("names the full node that refuses the most, where more than one is full next", async () => {
    const dialog = await openStarter(
      "timeline.fan-out",
      { ruleId: FULL_TARGET, trafficFactor: 8 },
      withOneReplicaEach,
    );

    expect(dialog).toHaveTextContent(
      /Fan-out queue is full nextIt then refuses ≈70% of its requests\. 1 other node is full too\./,
    );
  });

  it("offers no fix where the design would serve less, and names where the requests fail", async () => {
    const dialog = await openStarter(
      "checkout.fan-out",
      { ruleId: FULL_TARGET, trafficFactor: 4 },
      withOneReplicaEach,
    );

    expect(dialog).toHaveTextContent(
      /More replicas do not help.*of the requests still fail, most of them at Order records\./,
    );
    expect(within(dialog).queryByRole("button", { name: /^Apply/ })).toBeNull();
  });

  it("says why the new size is enough, at the foot of the window", async () => {
    const dialog = await openStarter("ingest.write-path", {
      ruleId: "capacity.at-limit",
      trafficFactor: 8,
    });

    expect(dialog).toHaveTextContent("At this size, Event store no longer refuses requests.");
  });

  it("counts what it clears, and says that the node it makes larger is still full", async () => {
    const dialog = await openStarter("ingest.write-path", {
      ruleId: ONE_REPLICA,
      trafficFactor: 4,
    });

    expect(dialog).toHaveTextContent(/Issue cleared/);
    expect(dialog).toHaveTextContent(
      "Event store is still fullIt still refuses ≈7% of its requests.",
    );
  });

  it("says where more messages are not delivered, where the fix moves the limit to them", async () => {
    const dialog = await openStarter("timeline.fan-out", {
      ruleId: "scale.fixed-fleet-saturated",
      trafficFactor: 4,
    });

    expect(dialog).toHaveTextContent(
      "This moves the limit and does not remove itThen 26% of the messages to Fan-out workers are not delivered (17% now).",
    );
    expect(within(dialog).getByRole("button", { name: "Apply anyway" })).toBeInTheDocument();
  });

  it("shows the share of the messages not delivered, where the fix gives their consumer room", async () => {
    const dialog = await openStarter("timeline.fan-out", {
      ruleId: "queue.consumer-cannot-keep-up",
      trafficFactor: 2,
    });

    expect(dialog).toHaveTextContent("Messages not delivered 2.5% to 0.0%");
    expect(dialog).toHaveTextContent("At this size, Fan-out workers no longer refuses messages.");
  });

  it("says where the requests still fail, where the fix moves no figure of them", async () => {
    const dialog = await openStarter("ingest.write-path", {
      ruleId: "async.silent-loss",
      trafficFactor: 16,
    });

    expect(dialog).toHaveTextContent(
      "Requests still failWith this fix, 86% of the requests still fail, most of them at Event store.",
    );
    expect(within(dialog).getByRole("button", { name: "Apply fix" })).toBeInTheDocument();
  });

  it("names a new issue, and offers the fix as usual where nothing else is wrong", async () => {
    const dialog = await openStarter("feed.read-path", {
      ruleId: "capacity.at-limit",
      trafficFactor: 8,
    });

    expect(dialog).toHaveTextContent("This adds 1 issueEmpty cache overloads the database.");
    expect(within(dialog).getByRole("button", { name: "Apply fix" })).toBeInTheDocument();
  });
});

describe("the message of a fix", () => {
  const system = (servedRps: number) =>
    ({ p99: 100, errorRate: 0, totalRps: servedRps, costUnits: 1 }) as SolveResult["system"];
  const issue = { ruleId: "a", title: "A", subjects: [{ kind: "node", id: "db" }] } as unknown;
  const effects: FixEffects = {
    design: { title: "", nodes: [], edges: [] },
    currentSystem: system(1000),
    resultingSystem: system(1000),
    findings: { cleared: [], appeared: [] },
    remainingIssue: undefined,
    sizedNodeIds: new Set(),
    movedLimits: [],
    largeSizes: [],
    messageLoss: undefined,
  };
  const kindOf = (changed: Partial<FixEffects>) =>
    findFixMessage({ ...effects, ...changed }, { kind: "none" })?.kind;
  const limit = { nodeId: "db", refusedShare: 0.2 };
  const large = { nodeId: "api", times: 12, cause: "traffic" as const };
  const loss = { nodeId: "workers", beforeShare: 0.17, share: 0.26 };

  it("is nothing where the fix does what a person expects", () => {
    expect(kindOf({})).toBeUndefined();
    expect(readApplyTone(undefined)).toBe("none");
  });

  it("is the worst one where a fix has more than one", () => {
    const all = {
      resultingSystem: system(900),
      movedLimits: [limit],
      largeSizes: [large],
      remainingIssue: issue as Finding,
    };

    expect(kindOf(all)).toBe("servesLess");
    expect(kindOf({ ...all, resultingSystem: system(1000) })).toBe("movesLimit");
    expect(
      kindOf({ ...all, resultingSystem: system(1000), movedLimits: [], messageLoss: loss }),
    ).toBe("losesMessages");
    expect(kindOf({ remainingIssue: all.remainingIssue, largeSizes: [large] })).toBe("keepsIssue");
    expect(kindOf({ largeSizes: [large] })).toBe("makesLarge");
  });

  it("is never silent about an issue that stays", () => {
    expect(kindOf({ remainingIssue: issue as Finding })).toBe("keepsIssue");
    expect(readApplyTone({ kind: "keepsIssue", issue: issue as Finding })).toBe("warning");
  });
});

describe("what a fix changes", () => {
  const store = { id: "events", componentId: "nosql-store", replicas: 1 };

  it("lists both settings of one node under one name, with the shards that the inspector shows", () => {
    const changes = listSubjectChanges(
      {
        op: "batch",
        label: "fix",
        commands: [
          { op: "setReplicas", nodeId: "events", replicas: 5 },
          { op: "setParam", nodeId: "events", key: "shards", value: 5 },
        ],
      },
      { title: "", nodes: [store], edges: [] },
      components,
    );

    expect(changes).toEqual([
      {
        subject: { kind: "node", nodeId: "events" },
        settings: [
          { label: "Replicas", before: "1", after: "5" },
          { label: "Shards", before: "4", after: "5" },
        ],
      },
    ]);
  });

  it("names the call that a held connection gets, and why", async () => {
    const design: Design = {
      title: "Live scores",
      nodes: [
        { id: "client", componentId: "client", replicas: 1, label: "Fans" },
        { id: "live", componentId: "realtime-server", replicas: 2, label: "Scores" },
      ],
      edges: [
        {
          id: "held",
          from: { nodeId: "client" },
          to: { nodeId: "live" },
          mode: "async",
          awaited: true,
          fanout: 1,
        },
      ],
    };
    const dialog = await openPreview(
      design,
      { ...buildDefaultWorkload("client"), rps: 1 },
      { ruleId: "realtime.held-connection-sync", trafficFactor: 1 },
    );

    expect(dialog).toHaveTextContent(/Fans to Scores.*Call Awaited to Asynchronous/);
    expect(dialog).toHaveTextContent("Nobody waits for a connection that stays open.");
  });
});

describe("the figures of the whole design", () => {
  const system = (change: Partial<SolveResult["system"]> = {}) =>
    ({
      p99: 117,
      errorRate: 0.001,
      totalRps: 4790,
      costUnits: 9.1,
      ...change,
    }) as SolveResult["system"];

  it("lists only a figure that moves at the precision it is printed with", () => {
    const after = system({ p99: 117.2, totalRps: 4790.1, costUnits: 14.05 });

    expect(listFigureMoves(system(), after)).toEqual([
      { label: "Cost", before: "9.1 units", after: "14.05 units", tone: "neutral" },
    ]);
  });

  it("shows a small loss of requests, which the red message reads", () => {
    const after = system({ totalRps: 4789 });

    expect(listFigureMoves(system(), after)).toEqual([
      { label: "Served", before: "4785 rps", after: "4784 rps", tone: "worse" },
    ]);
  });
});

describe("a fix that moves no figure at this traffic", () => {
  it("says so, says that a timeout here does not fire, and names the node at its limit", async () => {
    const dialog = await openStarter("checkout.fan-out", {
      ruleId: "retry.without-timeout",
      trafficFactor: 8,
    });

    expect(within(dialog).queryByText("Nothing else changes.")).toBeNull();
    expect(dialog).toHaveTextContent(
      /No figure changes at this traffic\. A timeout puts an end to a wait, and here no call waits that long\. Errors stay at ≈\d+(\.\d)?%\. The bottleneck is Order ledger\./,
    );

    await userEvent.click(within(dialog).getByRole("button", { name: "Order ledger" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByLabelText("selected")).toHaveTextContent(/^\S+$/);
  });

  it("names no limit and no errors where the design serves every request", async () => {
    const dialog = await openStarter("checkout.fan-out", {
      ruleId: "retry.without-timeout",
      trafficFactor: 1,
    });

    expect(dialog).toHaveTextContent(/A timeout puts an end to a wait/);
    expect(dialog).not.toHaveTextContent(/Errors stay at|The bottleneck is/);
  });
});

describe("the names in the preview", () => {
  it("select what they name and close the window, with the fix not applied", async () => {
    const dialog = await openStarter("checkout.fan-out", {
      ruleId: "retry.without-timeout",
      trafficFactor: 1,
    });
    const designBefore = screen.getByLabelText("design").textContent;

    await userEvent.click(
      within(dialog).getByRole("button", { name: "Checkout API to Order ledger" }),
    );

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByLabelText("selected")).toHaveTextContent(/^orders-ledger$/);
    expect(screen.getByLabelText("design").textContent).toBe(designBefore);
  });

  it("are links with their icon in a message and in the reason too, and close the window", async () => {
    const dialog = await openStarter(
      "feed.read-path",
      { ruleId: FULL_TARGET, trafficFactor: 4 },
      withOneReplicaEach,
    );
    const inTheMessage = within(dialog).getByRole("button", { name: "Author profiles" });
    const ofTheChangedNode = within(dialog).getAllByRole("button", { name: "Feed API" });

    expect(ofTheChangedNode).toHaveLength(2);
    [inTheMessage, ofTheChangedNode[1]].forEach((link) => {
      expect(link?.querySelector("svg")).not.toBeNull();
    });

    await userEvent.click(inTheMessage);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByLabelText("selected")).toHaveTextContent(/^\S+$/);
  });

  it("do not take the focus when the window opens, which would light the first one", async () => {
    const dialog = await openStarter("checkout.fan-out", {
      ruleId: "retry.without-timeout",
      trafficFactor: 1,
    });

    // The dialog gives the focus in the frame after it opens.
    await waitFor(() => {
      expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
    });
  });
});

describe("the fix of a retry storm that a budget ends", () => {
  /** An app that calls a store with retries, where a burst can start a storm. */
  const retriedStore: Design = {
    title: "Retried store",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "api", componentId: "app-server", replicas: 4 },
      { id: "db", componentId: "sql-store", replicas: 1 },
    ],
    edges: [
      {
        id: "client-api",
        from: { nodeId: "client" },
        to: { nodeId: "api" },
        mode: "sync",
        fanout: 1,
      },
      {
        id: "api-db",
        from: { nodeId: "api" },
        to: { nodeId: "db" },
        mode: "sync",
        fanout: 1,
        timeoutMs: 40,
        retry: { attempts: 3 },
      },
    ],
  };

  it("changes the retry budget of the call, and no node", async () => {
    const dialog = await openPreview(
      retriedStore,
      { ...buildDefaultWorkload("client"), rps: 2000 },
      { ruleId: "retry.storm-can-start", trafficFactor: 1 },
    );

    expect(dialog).toHaveTextContent("App server to SQL storeRetry budget None to 20%");
    expect(dialog).toHaveTextContent("Past the budget, a failed call is not tried again.");
    expect(dialog).not.toHaveTextContent("Replicas");
    expect(dialog).toHaveTextContent(/Issue cleared/);
  });
});
