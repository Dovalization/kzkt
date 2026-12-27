import { useEffect } from "react";

import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { ComponentPalette } from "@/components/canvas/component-palette";
import { useInteractionStore } from "@/components/canvas/interaction-provider";
import { TrafficBar } from "@/components/canvas/traffic-bar";

import type { CanvasScene } from "@/app/scenes";
import type { InteractionStore } from "@/board/store";

/**
 * A search ranks across the whole list, so Return takes the best match.
 *
 * Opened from a port, the palette splits the list into "Suggested" and "Everything else".
 * `cmdk` ranks the rows inside a group and leaves the groups where they were, so typing "CDN"
 * from a client listed the load balancer first and Return added it.
 */

const clientScene: CanvasScene = {
  name: "design",
  design: {
    id: "design-id",
    design: {
      title: "A client",
      nodes: [{ id: "client", componentId: "client", replicas: 1 }],
      edges: [],
      layout: { client: { x: 0, y: 0 } },
    },
    workload: { rps: 100, requestClasses: [] },
  },
};

const tap: { store?: InteractionStore } = {};

function CaptureInteraction() {
  const store = useInteractionStore();

  useEffect(() => {
    tap.store = store;
  }, [store]);

  return null;
}

const openPaletteFromTheClientPort = () => {
  const store = tap.store;
  if (!store) throw new Error("the providers should have mounted");

  act(() => {
    store.getState().setGesture({
      kind: "newEdge",
      fromNodeId: "client",
      fromPortName: "requests",
      fromSide: "right",
      startScreenPoint: { x: 0, y: 0 },
      currentScreenPoint: { x: 100, y: 0 },
      candidateNodeId: undefined,
    });
    store.getState().setPaletteOpen(true, { x: 200, y: 0 });
  });
};

beforeEach(() => {
  localStorage.clear();
});

beforeAll(() => {
  Element.prototype.scrollIntoView = () => undefined;
});

describe("the palette opened from a port, with a search typed", () => {
  it("lists the exact match first, whatever group the port put it in", async () => {
    render(
      <CanvasProviders scene={clientScene}>
        <CaptureInteraction />
        <ComponentPalette onPlace={() => undefined} />
      </CanvasProviders>,
    );
    openPaletteFromTheClientPort();

    await userEvent.type(await screen.findByRole("combobox"), "CDN");

    const [firstRow] = screen.getAllByRole("option");
    expect(firstRow).toHaveTextContent("CDN");
    expect(firstRow).toHaveAttribute("aria-selected", "true");
  });

  it("arms the CDN when Return is pressed", async () => {
    render(
      <CanvasProviders scene={clientScene}>
        <CaptureInteraction />
        <ComponentPalette onPlace={() => undefined} />
      </CanvasProviders>,
    );
    openPaletteFromTheClientPort();

    await userEvent.type(await screen.findByRole("combobox"), "CDN{Enter}");

    expect(tap.store?.getState().gesture).toMatchObject({ kind: "placement", component: "cdn" });
  });

  it("lists a product's exact name before a loose letter match on another component", async () => {
    render(
      <CanvasProviders scene={clientScene}>
        <CaptureInteraction />
        <ComponentPalette onPlace={() => undefined} />
      </CanvasProviders>,
    );
    openPaletteFromTheClientPort();

    await userEvent.type(await screen.findByRole("combobox"), "SQS");

    const [firstRow] = screen.getAllByRole("option");
    expect(firstRow).toHaveTextContent("Message queue · Amazon SQS");
    expect(firstRow).toHaveAttribute("aria-selected", "true");
  });

  it("still lists a part of a product's name below an exact one", async () => {
    render(
      <CanvasProviders scene={clientScene}>
        <CaptureInteraction />
        <ComponentPalette onPlace={() => undefined} />
      </CanvasProviders>,
    );
    openPaletteFromTheClientPort();

    await userEvent.type(await screen.findByRole("combobox"), "Postgres");

    expect(screen.getAllByRole("option")[0]).toHaveTextContent("SQL store · PostgreSQL");
  });
});

describe("the palette's title bar", () => {
  it("says what the palette is for, and closes from the keyboard without choosing a row", async () => {
    render(
      <CanvasProviders scene={clientScene}>
        <CaptureInteraction />
        <ComponentPalette onPlace={() => undefined} />
      </CanvasProviders>,
    );
    act(() => {
      tap.store?.getState().setPaletteOpen(true);
    });
    expect(await screen.findByRole("dialog", { name: "Add a component" })).toBeVisible();

    screen.getByRole("button", { name: "Close" }).focus();
    await userEvent.keyboard("{Enter}");

    expect(tap.store?.getState().isPaletteOpen).toBe(false);
    expect(tap.store?.getState().gesture.kind).toBe("idle");
  });
});

describe("closing the palette", () => {
  it("gives the focus back to Add a component, wherever it was before", async () => {
    const user = userEvent.setup();
    render(
      <CanvasProviders scene={clientScene}>
        <CaptureInteraction />
        <button type="button">Somewhere else</button>
        <TrafficBar />
        <ComponentPalette onPlace={() => undefined} />
      </CanvasProviders>,
    );
    screen.getByRole("button", { name: "Somewhere else" }).focus();
    act(() => {
      tap.store?.getState().setPaletteOpen(true);
    });
    await screen.findByRole("dialog", { name: "Add a component" });

    await user.keyboard("{Escape}");

    await vi.waitFor(() => {
      expect(screen.getByRole("button", { name: "Add a component" })).toHaveFocus();
    });
  });
});

const openPalette = async () => {
  render(
    <CanvasProviders scene={clientScene}>
      <CaptureInteraction />
      <ComponentPalette onPlace={() => undefined} />
    </CanvasProviders>,
  );
  act(() => {
    tap.store?.getState().setPaletteOpen(true);
  });
  return await screen.findByRole("combobox");
};

const COMPONENT_COUNT = 20;

describe("the palette's search field", () => {
  it("has no clear button while the field is empty", async () => {
    await openPalette();

    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
  });

  it("clears the search with the × in the field, and the focus stays in the field", async () => {
    const field = await openPalette();
    await userEvent.type(field, "pg");

    await userEvent.click(screen.getByRole("button", { name: "Clear search" }));

    expect(field).toHaveValue("");
    expect(field).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
  });

  it("clears the search at the first Escape and closes at the second", async () => {
    const field = await openPalette();
    await userEvent.type(field, "pg");

    await userEvent.keyboard("{Escape}");
    expect(field).toHaveValue("");
    expect(tap.store?.getState().isPaletteOpen).toBe(true);

    await userEvent.keyboard("{Escape}");
    expect(tap.store?.getState().isPaletteOpen).toBe(false);
  });

  it("says how many components it shows, of all of them", async () => {
    const field = await openPalette();
    expect(
      screen.getByText(`${COMPONENT_COUNT} of ${COMPONENT_COUNT} components`),
    ).toBeInTheDocument();

    await userEvent.type(field, "pg");

    expect(screen.getByText(`1 of ${COMPONENT_COUNT} components`)).toBeInTheDocument();
    expect(screen.getAllByRole("option")[0]).toHaveTextContent("SQL store · PostgreSQL");
  });
});

/** As though this browser had added these components this often, before the palette opens. */
const storeAdditions = (additions: [componentId: string, count: number][]) => {
  localStorage.setItem("kzkt.palette.added", JSON.stringify(additions));
};

describe("the palette's group of frequently used components", () => {
  it("is first, and counts each component once although it is listed twice", async () => {
    storeAdditions([
      ["load-balancer", 2],
      ["sql-store", 3],
      ["app-server", 5],
    ]);
    await openPalette();

    expect(screen.getByText("Frequently used")).toBeInTheDocument();
    const [firstRow, secondRow, thirdRow] = screen.getAllByRole("option");
    expect([firstRow, secondRow, thirdRow].map((row) => row?.textContent)).toEqual([
      "App server",
      "SQL store",
      "Load balancer",
    ]);
    expect(firstRow).toHaveAttribute("aria-selected", "true");
    expect(screen.getAllByRole("option", { name: "SQL store" })).toHaveLength(2);
    expect(
      screen.getByText(`${COMPONENT_COUNT} of ${COMPONENT_COUNT} components`),
    ).toBeInTheDocument();
  });

  it("is not there before three different components were added", async () => {
    storeAdditions([
      ["sql-store", 3],
      ["app-server", 5],
    ]);
    await openPalette();

    expect(screen.queryByText("Frequently used")).toBeNull();
    expect(screen.getAllByRole("option")[0]).toHaveTextContent("Client");
  });

  it("is not there while a person searches", async () => {
    storeAdditions([
      ["load-balancer", 2],
      ["sql-store", 3],
      ["app-server", 5],
    ]);
    const field = await openPalette();

    await userEvent.type(field, "sql");

    expect(screen.queryByText("Frequently used")).toBeNull();
    expect(screen.getAllByRole("option", { name: "SQL store" })).toHaveLength(1);
  });

  it("is not there when the palette asks what follows a pulled edge", async () => {
    render(
      <CanvasProviders scene={clientScene}>
        <CaptureInteraction />
        <ComponentPalette onPlace={() => undefined} />
      </CanvasProviders>,
    );
    storeAdditions([
      ["load-balancer", 2],
      ["sql-store", 3],
      ["app-server", 5],
    ]);
    openPaletteFromTheClientPort();
    await screen.findByRole("combobox");

    expect(screen.queryByText("Frequently used")).toBeNull();
  });
});
