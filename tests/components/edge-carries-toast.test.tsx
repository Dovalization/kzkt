import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { EdgePanel } from "@/components/canvas/inspector/edge-panel";
import { toast } from "@/components/ui/toast";

import type { CanvasScene } from "@/app/scenes";
import type { Edge } from "kzkt/design/design";

/** Unticking a class on an edge says what stopped, and offers Undo (A77). */

const scene: CanvasScene = {
  name: "design",
  design: {
    id: "design-id",
    design: {
      title: "Feed",
      nodes: [
        { id: "client", componentId: "client", replicas: 1, label: "Feed API" },
        { id: "posts", componentId: "app-server", replicas: 1, label: "Posts" },
        { id: "audit", componentId: "app-server", replicas: 1, label: "Audit" },
      ],
      edges: [
        {
          id: "to-posts",
          from: { nodeId: "client" },
          to: { nodeId: "posts" },
          mode: "sync",
          fanout: { byRequestClass: { default: 3 } },
        },
        {
          id: "to-audit",
          from: { nodeId: "client" },
          to: { nodeId: "audit" },
          mode: "sync",
          fanout: 1,
          label: "record the write",
        },
      ],
    },
    workload: {
      rps: 1000,
      requestClasses: [
        { id: "default", label: "User traffic", entryNodeId: "client", traffic: { share: 1 } },
      ],
    },
  },
};

function PanelOf({ edgeId }: { edgeId: string }) {
  const edge = useDesign((state) => state.design.edges.find((each) => each.id === edgeId));
  const classCount = useDesign((state) => state.workload.requestClasses.length);
  if (!edge) throw new Error("the design should hold the edge");

  const written = JSON.stringify({ edge, classCount });

  return (
    <>
      <output aria-label="written">{written}</output>
      <EdgePanel edge={edge} state={undefined} />
    </>
  );
}

const written = (): { edge: Edge; classCount: number } =>
  JSON.parse(screen.getByLabelText("written").textContent) as { edge: Edge; classCount: number };

const open = (edgeId: string) => {
  const add = vi.spyOn(toast, "add").mockReturnValue("toast-id");
  vi.spyOn(toast, "close").mockImplementation(() => undefined);
  render(
    <CanvasProviders scene={scene}>
      <PanelOf edgeId={edgeId} />
    </CanvasProviders>,
  );
  return add;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("unticking a request class in Carries", () => {
  it("names the class and the edge by its two nodes", async () => {
    const add = open("to-posts");

    await userEvent.click(screen.getByRole("checkbox", { name: /^(Carries )?Writes$/ }));

    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Requests of class Writes no longer take Feed API → Posts.",
      }),
    );
  });

  it("names the edge by its ends even when it has a label", async () => {
    const add = open("to-audit");

    await userEvent.click(screen.getByRole("checkbox", { name: /^(Carries )?Reads$/ }));

    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Requests of class Reads no longer take Feed API → Audit.",
      }),
    );
  });

  it("says nothing when a class is ticked back on", async () => {
    const add = open("to-posts");
    await userEvent.click(screen.getByRole("checkbox", { name: /^(Carries )?Writes$/ }));
    add.mockClear();

    await userEvent.click(screen.getByRole("checkbox", { name: /^(Carries )?Writes$/ }));

    expect(add).not.toHaveBeenCalled();
  });

  it("undoes the untick and keeps the split into Reads and Writes, which is not undoable", async () => {
    const add = open("to-posts");
    await userEvent.click(screen.getByRole("checkbox", { name: /^(Carries )?Writes$/ }));
    expect(written().classCount).toBe(2);

    const onClick = add.mock.calls[0]?.[0].actionProps?.onClick;
    if (!onClick) throw new Error("the toast should offer Undo");
    act(() => {
      onClick({} as never);
    });

    expect(written().classCount).toBe(2);
    expect(written().edge.carries).toBeUndefined();
    expect(written().edge.fanout).toEqual({ byRequestClass: { read: 3, write: 3 } });
  });
});
