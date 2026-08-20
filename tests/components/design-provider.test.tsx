import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/ui/toast", () => ({ toast: { add: vi.fn() } }));

import { createSeedDesign } from "kzkt/design/new-design";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesignStore } from "@/components/canvas/design-provider";
import { toast } from "@/components/ui/toast";

/**
 * `dispatch`/`undo`/`redo`/`setWorkload` no-op on a read-only store — proven
 * against the store directly in `tests/design-store.test.ts`. What's only
 * provable here, with React actually mounted, is that a rejection turns into
 * the visible feedback `design-provider.tsx` is responsible for: the toast
 * manager is mocked because rendering Base UI's real portal/animation stack
 * would test Base UI, not this integration.
 */

function TriggerDispatch({ nodeId }: { nodeId: string }) {
  const store = useDesignStore();
  return (
    <button
      onClick={() => {
        store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 2 }, "scaled it to 2");
      }}
    >
      trigger
    </button>
  );
}

const mount = (readOnly: boolean) => {
  const design = createSeedDesign(() => crypto.randomUUID());
  const nodeId = design.nodes[0]?.id;
  if (!nodeId) throw new Error("the seed design should have a node");

  render(
    <CanvasProviders
      scene={{ name: "design", design: { id: "design-row", design } }}
      readOnly={readOnly}
    >
      <TriggerDispatch nodeId={nodeId} />
    </CanvasProviders>,
  );
};

describe("design-provider's read-only feedback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not toast when the design is editable", async () => {
    mount(false);

    await userEvent.click(screen.getByRole("button", { name: "trigger" }));

    expect(toast.add).not.toHaveBeenCalled();
  });

  it("toasts a permission message when read-only", async () => {
    mount(true);

    await userEvent.click(screen.getByRole("button", { name: "trigger" }));

    expect(toast.add).toHaveBeenCalledWith({
      title: "You don't have permission to edit this design",
      type: "error",
    });
  });

  it("toasts once per rejection, not once per render", async () => {
    mount(true);

    await userEvent.click(screen.getByRole("button", { name: "trigger" }));
    await userEvent.click(screen.getByRole("button", { name: "trigger" }));

    expect(toast.add).toHaveBeenCalledTimes(2);
  });
});
