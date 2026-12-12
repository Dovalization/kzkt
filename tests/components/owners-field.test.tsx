import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign, useDesignStore } from "@/components/canvas/design-provider";
import { GroupPanel } from "@/components/canvas/inspector/group-panel";
import { NodePanel } from "@/components/canvas/inspector/node-panel";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "kzkt/design/design";

/**
 * ADR-048 puts `owners` on a node and on a group, and the inspector shows it for both. Each
 * change is one command, so one undo takes it back, and none of them writes an empty list.
 */
const components = buildComponentRegistry();

const START: Design = {
  title: "Owners",
  nodes: [{ id: "api", componentId: "app-server", replicas: 2 }],
  edges: [],
  groups: [{ id: "payments", label: "Payments", tags: [], childIds: ["api"] }],
};

const scene = (design: Design): CanvasScene => ({
  name: "design",
  design: { id: "design-id", design, workload: undefined },
});

function Panels({ kind }: { kind: "node" | "group" }) {
  const store = useDesignStore();
  const held = useDesign((state) => state.design);
  const node = held.nodes.find((each) => each.id === "api");
  const group = held.groups?.find((each) => each.id === "payments");
  const component = node ? components.get(node.componentId) : undefined;
  if (!node || !group || !component) throw new Error("the design should hold the node and group");

  const written = JSON.stringify(kind === "node" ? node : group);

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
      {kind === "node" ? (
        <NodePanel node={node} component={component} state={undefined} />
      ) : (
        <GroupPanel group={group} />
      )}
    </>
  );
}

const mount = (kind: "node" | "group") =>
  render(
    <CanvasProviders scene={scene(START)}>
      <Panels kind={kind} />
    </CanvasProviders>,
  );

const readWritten = (): { owners?: string[] } =>
  JSON.parse(screen.getByLabelText("written").textContent ?? "{}") as { owners?: string[] };

describe.each(["node", "group"] as const)("the owners of a %s", (kind) => {
  it("start empty, and say so", () => {
    mount(kind);
    expect(screen.getByText(/^No owners/)).toBeDefined();
    expect(readWritten().owners).toBeUndefined();
  });

  it("gain an owner from the field, and one undo takes it back", async () => {
    const user = userEvent.setup();
    mount(kind);

    await user.type(screen.getByLabelText("Add an owner"), "  Payments {Enter}");
    expect(readWritten().owners).toEqual(["Payments"]);

    await user.type(screen.getByLabelText("Add an owner"), "Risk");
    await user.click(screen.getByRole("button", { name: "Add owner" }));
    expect(readWritten().owners).toEqual(["Payments", "Risk"]);

    await act(async () => {
      await user.click(screen.getByRole("button", { name: "Undo" }));
    });
    expect(readWritten().owners).toEqual(["Payments"]);
  });

  it("ignore a name that is already there", async () => {
    const user = userEvent.setup();
    mount(kind);

    await user.type(screen.getByLabelText("Add an owner"), "Payments{Enter}");
    await user.type(screen.getByLabelText("Add an owner"), "Payments{Enter}");
    expect(readWritten().owners).toEqual(["Payments"]);
  });

  it("drop the key when the last one goes, so no empty list is written", async () => {
    const user = userEvent.setup();
    mount(kind);

    await user.type(screen.getByLabelText("Add an owner"), "Payments{Enter}");
    await user.click(screen.getByRole("button", { name: "Remove Payments as owner" }));
    expect(readWritten()).not.toHaveProperty("owners");
    expect(screen.getByText(/^No owners/)).toBeDefined();
  });
});
