import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign, useDesignStore } from "@/components/canvas/design-provider";
import { NodePanel } from "@/components/canvas/inspector/node-panel";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "kzkt/design/design";

const components = buildComponentRegistry();

const START: Design = {
  title: "Notes",
  nodes: [{ id: "api", componentId: "app-server", replicas: 2 }],
  edges: [],
};

const scene: CanvasScene = {
  name: "design",
  design: { id: "design-id", design: START, workload: undefined },
};

function Panel() {
  const store = useDesignStore();
  const node = useDesign((state) => state.design.nodes.find((each) => each.id === "api"));
  const component = node ? components.get(node.componentId) : undefined;
  if (!node || !component) throw new Error("the design should hold the node");

  return (
    <>
      <output aria-label="written">{JSON.stringify(node)}</output>
      <button
        type="button"
        onClick={() => {
          store.getState().undo();
        }}
      >
        Undo
      </button>
      <NodePanel node={node} component={component} state={undefined} />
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

describe("the notes of a node", () => {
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
