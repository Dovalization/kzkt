import { useEffect } from "react";

import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { ComponentPalette } from "@/components/canvas/component-palette";
import { useInteractionStore } from "@/components/canvas/interaction-provider";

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
