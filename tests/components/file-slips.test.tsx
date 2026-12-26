import "fake-indexeddb/auto";

import { type ReactNode, useEffect } from "react";

import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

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
import { SLIP_TEXTS } from "kzkt/design/format/slips";
import { parseDesignText } from "kzkt/design/format/text";
import { readFileSync } from "node:fs";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesignStore } from "@/components/canvas/design-provider";
import { IssuesPanel } from "@/components/canvas/issues-panel";
import { toast, Toaster } from "@/components/ui/toast";
import { initRepository, readFile, writeFile } from "@/workspace/storage/working-tree";

import type { RepositoryHome } from "@/app/scenes";
import type { DesignStore } from "@/design/store";

/** A design file that somebody edited by hand, opened on the board. */

// With no timeout on a call, so that a slip can be the only line that states one.
const TEMPLATE = readFileSync("designs-template/shop.design.yaml", "utf8").replaceAll(
  /^ {4}timeoutMs: \d+\n/gm,
  "",
);
const EDGE = "      nodeId: edge\n    mode: sync\n";
const NODE = "    label: Shop API\n    replicas: 3\n";
const ENTRY = "      label: Buy\n      entryNodeId: client";
const swap = (text: string, from: string, to: string): string => {
  if (!text.includes(from)) throw new Error(`The file has no ${from}`);
  return text.replace(from, to);
};

const held: { store: DesignStore | null } = { store: null };
function Probe() {
  const store = useDesignStore();
  useEffect(() => {
    held.store = store;
  });
  return null;
}

/** `beside` is a part of the app that the test reads, on the same board. */
const openFile = async (text: string, beside: ReactNode = null) => {
  const home: RepositoryHome = {
    repositoryId: "local-slips",
    workspaceId: (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-"),
    designPath: "shop.design.yaml",
    author: { name: "Ada", email: "ada@example.com" },
  };
  await initRepository(home.workspaceId, home.repositoryId);
  await writeFile(home.workspaceId, home.repositoryId, home.designPath, text);
  const { document } = parseDesignText(text);
  const scene = {
    name: "design" as const,
    design: {
      id: "local-slips",
      design: fromDesignDocument(document),
      workload: toWorkload(document),
      repository: home,
    },
  };
  const page = () => (
    <>
      <CanvasProviders scene={{ ...scene }}>
        <Probe />
        {beside}
      </CanvasProviders>
      <Toaster />
    </>
  );
  const { rerender } = render(page());
  const store = held.store;
  if (store === null) throw new Error("There is no store.");
  return {
    store,
    readDisk: async () =>
      (await readFile(home.workspaceId, home.repositoryId, home.designPath)) ?? "",
    openAgain: () => {
      rerender(page());
    },
  };
};

const edgeTimeouts = (store: DesignStore) =>
  store
    .getState()
    .design.edges.map((edge) => edge.timeoutMs)
    .filter(Boolean);

afterEach(() => {
  toast.close();
});

describe("one line that nothing reads", () => {
  it("is said, and one press puts its value under the right name", async () => {
    const user = userEvent.setup();
    const text = swap(TEMPLATE, EDGE, `${EDGE}    timeout: 200\n`);
    const { store, readDisk } = await openFile(text);

    expect(await screen.findByText("“timeout” has no effect")).toBeInTheDocument();
    // The arrow is an icon with a word of its own.
    expect(screen.getByText(/It is in the file, at Shoppers/)).toHaveTextContent(
      /Load balancer\. Did you mean timeoutMs\? Your next change removes it from the file\.$/,
    );
    expect(await readDisk()).toBe(text);

    await user.click(screen.getByRole("button", { name: "Use timeoutMs" }));
    expect(edgeTimeouts(store)).toEqual([200]);
    await waitFor(async () => {
      expect(await readDisk()).toContain("timeoutMs: 200");
    });
    expect(await readDisk()).not.toContain("timeout: 200");
    store.getState().undo();
    expect(edgeTimeouts(store)).toEqual([]);
  });

  it("says why a press does nothing, where the design has the value by now", async () => {
    const user = userEvent.setup();
    const { store } = await openFile(swap(TEMPLATE, EDGE, `${EDGE}    timeout: 200\n`));
    const use = await screen.findByRole("button", { name: "Use timeoutMs" });
    const edgeId =
      store.getState().design.edges.find((edge) => edge.to.nodeId === "edge")?.id ?? "";
    store
      .getState()
      .dispatch({ op: "patchEdge", edgeId, patch: { timeoutMs: 50 } }, "set the timeout");

    await user.click(use);

    expect(await screen.findByText("This design changed")).toBeInTheDocument();
    expect(edgeTimeouts(store)).toEqual([50]);
  });

  it("is said once, also when the page binds the design again", async () => {
    const { openAgain } = await openFile(swap(TEMPLATE, EDGE, `${EDGE}    timeout: 200\n`));
    await screen.findByText("“timeout” has no effect");
    openAgain();
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(screen.getAllByText("“timeout” has no effect")).toHaveLength(1);
  });

  it("offers no press for a value that does not fit, and shows the line", async () => {
    const user = userEvent.setup();
    await openFile(swap(TEMPLATE, EDGE, `${EDGE}    retries: 3\n`));

    await screen.findByText("“retries” has no effect");
    expect(screen.queryByRole("button", { name: /^Use/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Show" }));

    const dialog = await screen.findByRole("dialog", { name: "Check the design file" });
    expect(within(dialog).getByText("retries: 3")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: /^Use/ })).toBeNull();
  });
});

describe("more than one", () => {
  it("are rows, and a row stays after another one is repaired", async () => {
    const user = userEvent.setup();
    const text = swap(
      swap(TEMPLATE, EDGE, `${EDGE}    timeout: 200\n`),
      NODE,
      `${NODE}    colour: red\n`,
    );
    const { store } = await openFile(text);
    expect(
      await screen.findByText("2 lines of it have no effect. Your next change removes them."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show" }));

    const dialog = await screen.findByRole("dialog", { name: "Check the design file" });
    expect(dialog).toHaveTextContent("These lines have no effect.");
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(2);
    await user.click(within(dialog).getByRole("button", { name: "Use timeoutMs" }));

    expect(edgeTimeouts(store)).toEqual([200]);
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(1);
    expect(within(dialog).getByText("colour: red")).toBeInTheDocument();
  });
});

const openWithIssues = async (text: string) => await openFile(text, <IssuesPanel />);
const findFileGroup = async () => await screen.findByRole("region", { name: "File" });
const queryFileGroup = () => screen.queryByRole("region", { name: "File" });

describe("the group File in Issues", () => {
  it("lists a line of the file, and its button takes the line out of the group", async () => {
    const user = userEvent.setup();
    const { store } = await openWithIssues(swap(TEMPLATE, EDGE, `${EDGE}    timeout: 200\n`));

    const group = await findFileGroup();
    expect(group).toHaveTextContent("“timeout” has no effect");

    await user.click(
      within(group).getByRole("button", { name: "Use timeoutMs for “timeout” has no effect" }),
    );
    expect(edgeTimeouts(store)).toEqual([200]);
    expect(queryFileGroup()).not.toBeInTheDocument();
  });

  it("says what is wrong, why and how to fix it, with the line and its button", async () => {
    const user = userEvent.setup();
    const { store } = await openFile(
      swap(TEMPLATE, EDGE, `${EDGE}    timeout: 200\n`),
      <IssuesPanel />,
    );

    await user.click(
      within(await findFileGroup()).getByRole("button", {
        name: "Why “timeout” has no effect",
      }),
    );
    // The message at open is a dialog too, so this one is found by its heading.
    const heading = await screen.findByRole("heading", { name: "What it means" });
    const explanation = heading.closest<HTMLElement>("[role=dialog]");
    if (!explanation) throw new Error("The explanation is not in a dialog.");
    expect(explanation).toHaveTextContent("Did you mean timeoutMs?");
    expect(explanation).toHaveTextContent("timeout: 200");
    expect(explanation).toHaveTextContent(SLIP_TEXTS["unread-key"].howToFix);

    await user.click(within(explanation).getByRole("button", { name: "Use timeoutMs" }));
    expect(edgeTimeouts(store)).toEqual([200]);
  });

  it("drops a line with nothing to offer once a change writes the file without it", async () => {
    const { store } = await openWithIssues(swap(TEMPLATE, NODE, `${NODE}    colour: red\n`));
    expect(await findFileGroup()).toHaveTextContent("“colour” has no effect");

    const [node] = store.getState().design.nodes;
    if (!node) throw new Error("The design has no node.");
    act(() => {
      store
        .getState()
        .dispatch({ op: "setNodeLabel", nodeId: node.id, label: "Renamed" }, "rename");
    });

    await waitFor(() => {
      expect(queryFileGroup()).not.toBeInTheDocument();
    });
  });

  it("keeps a line that the board can still take, also after a change", async () => {
    const { store } = await openWithIssues(swap(TEMPLATE, EDGE, `${EDGE}    timeout: 200\n`));
    await findFileGroup();

    const [node] = store.getState().design.nodes;
    if (!node) throw new Error("The design has no node.");
    act(() => {
      store
        .getState()
        .dispatch({ op: "setNodeLabel", nodeId: node.id, label: "Renamed" }, "rename");
    });

    expect(queryFileGroup()).toHaveTextContent("“timeout” has no effect");
  });

  it("lists a request that enters nowhere until it has an entry point", async () => {
    const user = userEvent.setup();
    await openWithIssues(swap(TEMPLATE, ENTRY, ENTRY.replace("client", "clint")));

    const group = await findFileGroup();
    await user.click(within(group).getByRole("button", { name: "Why buy has no entry point" }));
    await user.click(await screen.findByRole("combobox", { name: "Entry point of Buy" }));
    await user.click(await screen.findByRole("option", { name: "Load balancer" }));
    expect(queryFileGroup()).not.toBeInTheDocument();
  });
});

describe("a request that enters at a node which is not there", () => {
  const entryOfBuy = (store: DesignStore) =>
    store.getState().workload.requestClasses.find(({ id }) => id === "buy")?.entryNodeId;

  it("keeps its entry, and one press takes the nearest node", async () => {
    const user = userEvent.setup();
    const { store, readDisk } = await openFile(
      swap(TEMPLATE, ENTRY, ENTRY.replace("client", "cleint")),
    );

    expect(await screen.findByText("Buy has no entry point")).toBeInTheDocument();
    expect(entryOfBuy(store)).toBe("cleint");
    await user.click(screen.getByRole("button", { name: "Use Shoppers" }));

    expect(entryOfBuy(store)).toBe("client");
    await waitFor(async () => {
      expect(await readDisk()).toBe(TEMPLATE);
    });
  });

  it("lets the person choose where no name is near", async () => {
    const user = userEvent.setup();
    const { store } = await openFile(swap(TEMPLATE, ENTRY, ENTRY.replace("client", "browser-app")));

    await user.click(await screen.findByRole("button", { name: "Show" }));
    await user.click(await screen.findByRole("combobox", { name: "Entry point of Buy" }));
    await user.click(await screen.findByRole("option", { name: "Load balancer" }));

    expect(entryOfBuy(store)).toBe("edge");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });
});
