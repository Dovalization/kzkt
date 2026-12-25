import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { EdgePanel } from "@/components/canvas/inspector/edge-panel";

import type { CanvasScene } from "@/app/scenes";
import type { WorkloadInput } from "kzkt/simulation/workload";

const READS_AND_WRITES: WorkloadInput = {
  rps: 1000,
  requestClasses: [
    { id: "read", label: "Reads", entryNodeId: "client", kind: "read", traffic: { share: 0.8 } },
    { id: "write", label: "Writes", entryNodeId: "client", kind: "write", traffic: { share: 0.2 } },
  ],
};

/** Reads go to the cache and on to the store. Writes skip the cache. */
const scene: CanvasScene = {
  name: "design",
  design: {
    id: "design-id",
    design: {
      title: "Reads past a cache",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "cache", componentId: "cache", replicas: 1 },
        { id: "store", componentId: "sql-store", replicas: 1 },
        { id: "unwired", componentId: "app-server", replicas: 1 },
      ],
      edges: [
        {
          id: "client-cache",
          from: { nodeId: "client" },
          to: { nodeId: "cache" },
          mode: "sync",
          fanout: 1,
          carries: ["read"],
        },
        {
          id: "client-store",
          from: { nodeId: "client" },
          to: { nodeId: "store" },
          mode: "sync",
          fanout: 1,
          carries: ["write"],
        },
        {
          id: "cache-store",
          from: { nodeId: "cache" },
          to: { nodeId: "store" },
          mode: "sync",
          fanout: 1,
        },
        {
          id: "unwired-store",
          from: { nodeId: "unwired" },
          to: { nodeId: "store" },
          mode: "sync",
          fanout: 1,
        },
        {
          id: "unwired-cache",
          from: { nodeId: "unwired" },
          to: { nodeId: "cache" },
          mode: "async",
          fanout: 1,
        },
      ],
    },
    workload: READS_AND_WRITES,
  },
};

function PanelOf({ edgeId }: { edgeId: string }) {
  const edge = useDesign((state) => state.design.edges.find((each) => each.id === edgeId));
  if (!edge) throw new Error("the design should hold the edge");

  return <EdgePanel edge={edge} state={undefined} />;
}

const open = (edgeId: string) =>
  render(
    <CanvasProviders scene={scene}>
      <PanelOf edgeId={edgeId} />
    </CanvasProviders>,
  );

/** Opens a class in the list, and gives back the box that holds its settings. */
const selectClass = (requestClass: string) => {
  const row = screen.getByRole("button", { name: new RegExp(`^${requestClass}\\b`) });
  if (row.getAttribute("aria-expanded") !== "true") fireEvent.click(row);
  return screen.getByRole("region", { name: requestClass });
};

const queryField = (label: string, requestClass: string) =>
  within(selectClass(requestClass)).queryByRole("spinbutton", { name: label });

const readEdge = (edgeId: string) =>
  window.designStore?.getState().design.edges.find((each) => each.id === edgeId);

describe("the per-class fields of an edge", () => {
  it("offer only the classes that can reach its source", () => {
    open("cache-store");

    expect(queryField("Fan-out", "Reads")).toBeInTheDocument();
    expect(queryField("Fan-out", "Writes")).not.toBeInTheDocument();
    expect(selectClass("Writes")).toHaveTextContent("Writes does not reach Cache");
  });

  it("offer only the classes the edge carries", () => {
    open("client-cache");

    expect(queryField("Fan-out", "Reads")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Carries Writes" })).not.toBeChecked();
    expect(screen.queryByRole("button", { name: /^Writes\b/ })).toBeNull();
  });

  it("give each field its help as the field's description", () => {
    open("unwired-store");

    expect(queryField("Fan-out", "Writes")).toHaveAccessibleDescription(
      expect.stringContaining("Downstream calls per inbound request. 1 is pass-through."),
    );
  });

  it("offer every class where no class reaches the source yet", () => {
    open("unwired-store");

    expect(queryField("Fan-out", "Reads")).toBeInTheDocument();
    expect(queryField("Fan-out", "Writes")).toBeInTheDocument();
  });
});

describe("a value that the request classes share", () => {
  it("changes for every linked class from any of them", () => {
    open("unwired-store");

    fireEvent.change(queryField("Fan-out", "Writes") ?? document.body, {
      target: { value: "3" },
    });

    expect(readEdge("unwired-store")?.fanout).toBe(3);
  });

  it("becomes the class's own on a click of the link, and keeps the value that shows", () => {
    open("unwired-store");
    const writes = selectClass("Writes");

    fireEvent.click(within(writes).getByRole("button", { name: /^Fan-out\. Shared with Reads/ }));

    expect(readEdge("unwired-store")?.fanout).toEqual({ byRequestClass: { write: 1 }, default: 1 });
    expect(screen.getByRole("button", { name: /^Writes\b/ })).toHaveAccessibleName(
      /has values of its own/,
    );
  });

  it("changes only the class that has its own, and links back to the shared value", () => {
    open("unwired-store");
    const writes = selectClass("Writes");
    fireEvent.click(within(writes).getByRole("button", { name: /^Fan-out\. Shared with Reads/ }));
    fireEvent.change(within(writes).getByRole("spinbutton", { name: "Fan-out" }), {
      target: { value: "4" },
    });

    expect(readEdge("unwired-store")?.fanout).toEqual({ byRequestClass: { write: 4 }, default: 1 });

    fireEvent.click(
      within(writes).getByRole("button", {
        name: "Fan-out. Only for Writes. Click to use the shared fan-out of 1.",
      }),
    );

    expect(readEdge("unwired-store")?.fanout).toBe(1);
  });

  it("links the attempts and the retry budget with one button", () => {
    open("unwired-store");
    const writes = selectClass("Writes");

    // Five fields and four links: fan-out, share, the timeout and the retry pair.
    expect(within(writes).getAllByRole("spinbutton")).toHaveLength(5);
    expect(within(writes).getAllByRole("button", { name: /\. Shared with Reads/ })).toHaveLength(3);
    expect(
      within(writes).getByRole("button", {
        name: "Attempts and retry budget are shared with Reads. Click to give Writes its own values.",
      }),
    ).toBeInTheDocument();
  });

  it("names both retry fields on the link of a class with its own retries", () => {
    open("unwired-store");
    const writes = selectClass("Writes");
    fireEvent.click(within(writes).getByRole("button", { name: /^Attempts and retry budget/ }));

    expect(
      within(writes).getByRole("button", {
        name: "Attempts and retry budget are only for Writes. Click to use the shared values.",
      }),
    ).toBeInTheDocument();
  });

  it("marks both retry fields while the retry link has the pointer or the focus", () => {
    open("unwired-store");
    const writes = selectClass("Writes");
    const retryLink = within(writes).getByRole("button", { name: /^Attempts and retry budget/ });
    const retryFields = [
      within(writes).getByRole("spinbutton", { name: "Attempts" }),
      within(writes).getByRole("spinbutton", { name: "Retry budget" }),
    ];
    const timeout = within(writes).getByRole("spinbutton", { name: "Timeout" });

    fireEvent.pointerEnter(retryLink);
    retryFields.forEach((field) => {
      expect(field).toHaveClass("border-ring");
    });
    expect(timeout).not.toHaveClass("border-ring");

    fireEvent.pointerLeave(retryLink);
    fireEvent.focus(retryLink);
    retryFields.forEach((field) => {
      expect(field).toHaveClass("border-ring");
    });

    fireEvent.blur(retryLink);
    retryFields.forEach((field) => {
      expect(field).not.toHaveClass("border-ring");
    });
  });

  it("puts the fields in their order on the grid: fan-out, share, timeout, then the retries", () => {
    open("unwired-store");
    const writes = selectClass("Writes");
    const names = within(writes)
      .getAllByRole("spinbutton")
      .map((field) => field.getAttribute("id"));
    const labels = names.map(
      (id) => writes.querySelector(`label[for="${String(id)}"]`)?.textContent,
    );

    expect(labels).toEqual(["Fan-out", "Share", "Timeout", "Attempts", "Retry budget"]);
  });

  it("gives the retry budget a bare percent, and says in its help what it is a percent of", () => {
    open("unwired-store");
    const budget = queryField("Retry budget", "Writes");

    expect(budget).toHaveAccessibleDescription(
      expect.stringContaining("as a percent of the base load"),
    );
    expect(budget).toHaveAccessibleDescription(expect.stringMatching(/%$/));
  });

  it("cannot give a class its own timeout while there is none to keep", () => {
    open("unwired-store");
    const writes = selectClass("Writes");
    const link = within(writes).getByRole("button", { name: /^Timeout\. / });

    expect(link).toBeDisabled();
    expect(link).toHaveAccessibleName(
      "Timeout. Shared with Reads. Set a timeout to give Writes its own.",
    );
  });

  it("keeps the line's help closed while a link has the focus, so one panel shows", () => {
    open("unwired-store");
    const writes = selectClass("Writes");

    fireEvent.focus(within(writes).getByRole("button", { name: /^Fan-out\. / }));
    expect(screen.queryByRole("dialog", { name: "Fan-out" })).toBeNull();

    fireEvent.focus(within(writes).getByRole("spinbutton", { name: "Fan-out" }));
    expect(screen.getByRole("dialog", { name: "Fan-out" })).toBeInTheDocument();
  });

  it("gives the list its help in a panel, as the other lines have it", () => {
    open("unwired-store");

    fireEvent.focus(screen.getByRole("checkbox", { name: "Carries Writes" }));
    expect(screen.getByRole("dialog", { name: "Carries" })).toBeInTheDocument();
  });
});

describe("what the model does not cover about an edge", () => {
  it("stands at the setting that raises it, and in no section of its own", () => {
    open("unwired-store");

    expect(screen.queryByRole("heading", { name: "Caveats" })).toBeNull();
    const attempts = within(selectClass("Writes")).getByRole("spinbutton", { name: "Attempts" });
    expect(attempts).toHaveAccessibleDescription(
      expect.stringContaining("Not counted: backoff and jitter."),
    );
  });
});
