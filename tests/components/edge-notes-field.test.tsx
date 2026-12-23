import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign, useDesignStore } from "@/components/canvas/design-provider";
import { EdgePanel } from "@/components/canvas/inspector/edge-panel";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "kzkt/design/design";

const START: Design = {
  title: "Notes",
  nodes: [
    { id: "api", componentId: "app-server", replicas: 2 },
    { id: "db", componentId: "sql-store", replicas: 1 },
  ],
  edges: [{ id: "reads", from: { nodeId: "api" }, to: { nodeId: "db" }, mode: "sync", fanout: 1 }],
};

const scene: CanvasScene = {
  name: "design",
  design: { id: "design-id", design: START, workload: undefined },
};

function Panel() {
  const store = useDesignStore();
  const edge = useDesign((state) => state.design.edges.find((each) => each.id === "reads"));
  if (!edge) throw new Error("the design should hold the edge");

  return (
    <>
      <output aria-label="written">{JSON.stringify(edge)}</output>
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

const mount = () =>
  render(
    <CanvasProviders scene={scene}>
      <Panel />
    </CanvasProviders>,
  );

const readNotes = (): string | undefined =>
  (JSON.parse(screen.getByLabelText("written").textContent ?? "{}") as { notes?: string }).notes;

describe("the notes of an edge", () => {
  it("write what is typed, over several lines, as one undo step", async () => {
    const user = userEvent.setup();
    mount();
    expect(readNotes()).toBeUndefined();

    await user.click(screen.getByRole("button", { name: "Add a note" }));
    await user.type(
      screen.getByRole("textbox", { name: "Notes" }),
      "From the load test{Enter}p99 from the dashboard",
    );
    expect(readNotes()).toBe("From the load test\np99 from the dashboard");

    await act(async () => {
      await user.click(screen.getByRole("button", { name: "Undo" }));
    });
    expect(readNotes()).toBeUndefined();
  });

  it("go from the design when the box is emptied, rather than staying as blank text", async () => {
    const user = userEvent.setup();
    mount();

    await user.click(screen.getByRole("button", { name: "Add a note" }));
    await user.type(screen.getByRole("textbox", { name: "Notes" }), "Why");
    expect(readNotes()).toBe("Why");

    await user.clear(screen.getByRole("textbox", { name: "Notes" }));
    expect(readNotes()).toBeUndefined();
    expect(screen.getByLabelText("written").textContent).not.toContain("notes");
  });
});
