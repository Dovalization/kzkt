import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign, useDesignStore } from "@/components/canvas/design-provider";
import { EdgePanel } from "@/components/canvas/inspector/edge-panel";

import type { CanvasScene } from "@/app/scenes";
import type { Design, Edge } from "kzkt/design/design";

const design = (call: Partial<Edge> = {}): Design => ({
  title: "Checkout",
  nodes: [
    { id: "orders", componentId: "app-server", replicas: 1 },
    { id: "payments", componentId: "app-server", replicas: 1 },
  ],
  edges: [
    {
      id: "call",
      from: { nodeId: "orders" },
      to: { nodeId: "payments" },
      mode: "sync",
      fanout: 1,
      ...call,
    },
  ],
});

function CallPanel() {
  const store = useDesignStore();
  const edge = useDesign((state) => state.design.edges.find((each) => each.id === "call"));
  if (!edge) throw new Error("the design should hold the edge");

  const written = JSON.stringify(edge);

  return (
    <>
      <output aria-label="written">{written}</output>
      <button
        type="button"
        onClick={() => {
          store.getState().undo();
        }}
      >
        Undo
      </button>
      <EdgePanel edge={edge} state={undefined} />
    </>
  );
}

const open = (call: Partial<Edge> = {}) => {
  const scene: CanvasScene = {
    name: "design",
    design: { id: "design-id", design: design(call), workload: undefined },
  };
  return render(
    <CanvasProviders scene={scene}>
      <CallPanel />
    </CanvasProviders>,
  );
};

const written = (): Edge => JSON.parse(screen.getByLabelText("written").textContent) as Edge;

/** The call is a pill in the header, and its list names each call with one line under it. */
const chooseCall = async (option: RegExp) => {
  const user = userEvent.setup();
  await user.click(screen.getByRole("combobox", { name: /^Call: / }));
  await user.click(await screen.findByRole("option", { name: option }));
};

const choose = async (select: string, option: RegExp) => {
  const user = userEvent.setup();
  await user.click(screen.getByRole("combobox", { name: select }));
  await user.click(await screen.findByRole("option", { name: option }));
};

describe("an asynchronous call that the caller waits on (A13)", () => {
  it("is a third mode, written as an async edge that is awaited", async () => {
    open();

    await chooseCall(/^Awaited$/);

    expect(written()).toMatchObject({ mode: "async", awaited: true });
  });

  it("removes awaited when the edge goes back to synchronous", async () => {
    open({ mode: "async", awaited: true });

    await chooseCall(/^Synchronous$/);

    expect(written().mode).toBe("sync");
    expect(written()).not.toHaveProperty("awaited");
  });

  it("removes awaited when the edge becomes plain asynchronous", async () => {
    open({ mode: "async", awaited: true });

    await chooseCall(/^Asynchronous$/);

    expect(written().mode).toBe("async");
    expect(written()).not.toHaveProperty("awaited");
  });
});

describe("the open share of a circuit breaker (A13)", () => {
  it("adds a breaker with the open share only, and writes no timing", async () => {
    const user = userEvent.setup();
    open();

    await user.type(screen.getByLabelText(/^Breaker open/), "20");

    expect(written().circuitBreaker).toEqual({ openShare: 0.2 });
  });

  it("removes the breaker when the share is cleared and nothing else declares it", async () => {
    const user = userEvent.setup();
    open({ circuitBreaker: { openShare: 0.2 } });

    await user.clear(screen.getByLabelText(/^Breaker open/));

    expect(written()).not.toHaveProperty("circuitBreaker");
  });

  it("keeps a timing that the file declares when the share is cleared", async () => {
    const user = userEvent.setup();
    open({ circuitBreaker: { errorRateThreshold: 0.5, openMs: 5000, openShare: 0.2 } });

    await user.clear(screen.getByLabelText(/^Breaker open/));

    expect(written().circuitBreaker).toEqual({ errorRateThreshold: 0.5, openMs: 5000 });
  });

  it("refuses a share above 100%, and keeps the last one that was not", async () => {
    const user = userEvent.setup();
    open();

    await user.type(screen.getByLabelText(/^Breaker open/), "200");

    expect(written().circuitBreaker).toEqual({ openShare: 0.2 });
  });

  it("shows a stored share as a percent", () => {
    open({ circuitBreaker: { openShare: 0.07 } });

    expect(screen.getByLabelText(/^Breaker open/)).toHaveValue("7");
  });

  it("is one undo for the whole typed value", async () => {
    const user = userEvent.setup();
    open();

    await user.type(screen.getByLabelText(/^Breaker open/), "25");
    await user.click(screen.getByRole("button", { name: "Undo" }));

    expect(written()).not.toHaveProperty("circuitBreaker");
  });
});

describe("the fallback of a call (A13)", () => {
  it("writes the chosen fallback, and calls the file's shed Fail fast", async () => {
    open();

    await choose("Fallback", /^Fail fast$/);

    expect(written().fallback).toBe("fail");
  });

  it("removes the fallback when None is chosen", async () => {
    open({ fallback: "stale-cache" });

    await choose("Fallback", /^None$/);

    expect(written()).not.toHaveProperty("fallback");
  });

  it("opens the list on a press, with what is not counted under it, and no panel over it", async () => {
    const user = userEvent.setup();
    open();

    await user.click(screen.getByRole("combobox", { name: "Fallback" }));

    expect(await screen.findByRole("listbox")).toHaveAccessibleDescription(
      "Not counted for stale cache and default value: how old the data is, and what a wrong default costs.",
    );
    expect(screen.queryByRole("dialog", { name: "Fallback" })).toBeNull();
  });

  it("undoes a chosen fallback", async () => {
    const user = userEvent.setup();
    open();

    await choose("Fallback", /^Default value$/);
    await user.click(screen.getByRole("button", { name: "Undo" }));

    expect(written()).not.toHaveProperty("fallback");
  });
});
