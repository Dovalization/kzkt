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

interface PanelsProps {
  kind: "node" | "group";
}

function Panels({ kind }: PanelsProps) {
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

const mount = (kind: "node" | "group", design: Design = START) =>
  render(
    <CanvasProviders scene={scene(design)}>
      <Panels kind={kind} />
    </CanvasProviders>,
  );

const readWritten = (): { owners?: string[] } =>
  JSON.parse(screen.getByLabelText("written").textContent ?? "{}") as { owners?: string[] };

/** A node's owners are on the line under its name, and a press opens their chips. */
const openNodeOwners = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole("button", { name: /^(Add owner|Owners:)/ }));
};

describe.each(["node", "group"] as const)("the owners of a %s", (kind) => {
  // A node with no owners says "Add owner", and that press opens the field.
  const openField = async (user: ReturnType<typeof userEvent.setup>) => {
    if (kind === "node") await openNodeOwners(user);
    else await user.click(screen.getByRole("button", { name: "Add an owner" }));
  };
  const emptyWords = kind === "node" ? "Add owner" : "None";

  it("start empty, and say so", () => {
    mount(kind);
    expect(screen.getByText(emptyWords)).toBeDefined();
    expect(screen.queryByRole("textbox", { name: "New owner" })).toBeNull();
    expect(readWritten().owners).toBeUndefined();
  });

  it("gain owners from a field that Add opens, and one undo takes the last back", async () => {
    const user = userEvent.setup();
    mount(kind);
    await openField(user);
    await user.type(screen.getByRole("textbox", { name: "New owner" }), "  Payments {Enter}");
    expect(readWritten().owners).toEqual(["Payments"]);

    await user.type(screen.getByRole("textbox", { name: "New owner" }), "Risk{Enter}");
    expect(readWritten().owners).toEqual(["Payments", "Risk"]);

    await act(async () => {
      await user.click(screen.getByRole("button", { name: "Undo" }));
    });
    expect(readWritten().owners).toEqual(["Payments"]);
  });

  it("ignore a name that is already there", async () => {
    const user = userEvent.setup();
    mount(kind);
    await openField(user);
    await user.type(screen.getByRole("textbox", { name: "New owner" }), "Payments{Enter}");
    await user.type(screen.getByRole("textbox", { name: "New owner" }), "Payments{Enter}");
    expect(readWritten().owners).toEqual(["Payments"]);
  });

  it("close the field on Escape with nothing added, and give the focus back to Add", async () => {
    const user = userEvent.setup();
    mount(kind);
    await openField(user);
    await user.type(screen.getByRole("textbox", { name: "New owner" }), "Payments{Escape}");
    expect(screen.queryByRole("textbox", { name: "New owner" })).toBeNull();
    expect(screen.getByRole("button", { name: "Add an owner" })).toHaveFocus();
    expect(readWritten().owners).toBeUndefined();
  });

  it("keep a typed name when the field loses the focus", async () => {
    const user = userEvent.setup();
    mount(kind);
    await openField(user);
    await user.type(screen.getByRole("textbox", { name: "New owner" }), "Payments");
    await user.tab();
    expect(readWritten().owners).toEqual(["Payments"]);
    expect(screen.queryByRole("textbox", { name: "New owner" })).toBeNull();
  });

  it("drop the key when the last one goes, so no empty list is written", async () => {
    const user = userEvent.setup();
    mount(kind);
    await openField(user);
    await user.type(screen.getByRole("textbox", { name: "New owner" }), "Payments{Enter}");
    await user.click(screen.getByRole("button", { name: "Remove Payments as owner" }));
    expect(readWritten()).not.toHaveProperty("owners");
    expect(screen.getByText("None")).toBeDefined();
  });
});

describe("a node with no owners", () => {
  it("opens with the field ready from Add owner, so that typing goes in at once", async () => {
    const user = userEvent.setup();
    mount("node");
    await openNodeOwners(user);

    expect(screen.getByRole("textbox", { name: "New owner" })).toHaveFocus();
    expect(screen.queryByText("None")).toBeNull();
  });
});

describe("a node with no owners of its own", () => {
  const OWNED_GROUP: Design = {
    ...START,
    groups: [
      { id: "payments", label: "Payments", tags: [], childIds: ["api"], owners: ["billing"] },
    ],
  };

  it("shows its group's owners as dashed chips with no remove, and names the group", async () => {
    const user = userEvent.setup();
    mount("node", OWNED_GROUP);
    await openNodeOwners(user);

    expect(
      screen.getByRole("button", { name: "billing, inherited from Payments" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Remove billing/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Payments" })).toBeInTheDocument();
  });

  it("opens the group in the inspector from the group's name", async () => {
    const user = userEvent.setup();
    mount("node", OWNED_GROUP);
    await openNodeOwners(user);

    await user.click(screen.getByRole("button", { name: "Payments" }));
    const selection = window.interactionStore?.getState().selection;
    expect(selection ? [...selection.groups] : []).toEqual(["payments"]);
  });

  it("takes owners of its own in place of the group's from Replace", async () => {
    const user = userEvent.setup();
    mount("node", OWNED_GROUP);
    await openNodeOwners(user);

    await user.click(screen.getByRole("button", { name: "Replace the inherited owners" }));
    await user.type(screen.getByRole("textbox", { name: "New owner" }), "risk{Enter}");
    expect(readWritten().owners).toEqual(["risk"]);
    expect(screen.queryByRole("button", { name: /inherited from/ })).toBeNull();
  });
});

describe("a node's owners on the line under its name", () => {
  it("offers to add one when there is none", () => {
    mount("node");

    expect(screen.getByRole("button", { name: "Add owner" })).toHaveTextContent("Add owner");
  });

  it("names the first owner and counts the others", () => {
    mount("node", {
      ...START,
      nodes: [
        {
          id: "api",
          componentId: "app-server",
          replicas: 2,
          owners: ["checkout", "sre", "payments"],
        },
      ],
    });

    expect(
      screen.getByRole("button", { name: "Owners: checkout, sre, payments" }),
    ).toHaveTextContent("checkout +2");
  });

  it("names the group that its inherited owners come from", () => {
    mount("node", {
      ...START,
      groups: [
        { id: "payments", label: "Payments", tags: [], childIds: ["api"], owners: ["billing"] },
      ],
    });

    expect(
      screen.getByRole("button", { name: "Owners: billing, from Payments" }),
    ).toHaveTextContent("billing");
  });

  it("has no Owners section of its own", () => {
    mount("node");

    expect(screen.queryByRole("heading", { name: "Owners" })).toBeNull();
  });
});
