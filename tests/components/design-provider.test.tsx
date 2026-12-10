import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/ui/toast", () => ({ toast: { add: vi.fn() } }));

import { createSeedDesign } from "kzkt/design/new-design";
import { useStore } from "zustand";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesignStore } from "@/components/canvas/design-provider";
import { toast } from "@/components/ui/toast";
import { readUnsavedDesign } from "@/design/storage/unsaved";
import { readUnsavedAttempt, writeUnsavedAttempt } from "@/scenario/storage/unsaved-attempt";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";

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

describe("an unsaved design", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  const mountUnsaved = () => {
    const design = createSeedDesign(() => crypto.randomUUID(), "Brave otter");
    const nodeId = design.nodes[0]?.id;
    if (!nodeId) throw new Error("the seed design should have a node");

    return render(
      <CanvasProviders
        scene={{
          name: "design",
          design: { id: "brave-otter", design, unsaved: { name: "brave-otter" } },
        }}
      >
        <TriggerDispatch nodeId={nodeId} />
      </CanvasProviders>,
    );
  };

  it("keeps an edit in the tab", async () => {
    const { unmount } = mountUnsaved();

    await userEvent.click(screen.getByRole("button", { name: "trigger" }));
    unmount();

    const read = readUnsavedDesign(window.sessionStorage, "brave-otter");
    expect(read.kind).toBe("found");
    if (read.kind !== "found") return;
    expect(read.unsaved.design.title).toBe("Brave otter");
    expect(read.unsaved.design.nodes[0]?.replicas).toBe(2);
  });

  it("says once, not on every write, that a full tab cannot keep it", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    });
    mountUnsaved();

    await userEvent.click(screen.getByRole("button", { name: "trigger" }));
    await waitFor(() => {
      expect(toast.add).toHaveBeenCalledTimes(1);
    });
    await userEvent.click(screen.getByRole("button", { name: "trigger" }));
    await new Promise((resolve) => setTimeout(resolve, 700));

    expect(toast.add).toHaveBeenCalledTimes(1);
    expect(toast.add).toHaveBeenCalledWith({
      title: "Not kept in this tab",
      description: "This tab has no room left to keep the design. Download it to keep a copy.",
      type: "error",
    });
  });
});

describe("a visitor's scenario attempt", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  function ScaleFirstNode() {
    const store = useDesignStore();
    const onClick = () => {
      const nodeId = store.getState().design.nodes[0]?.id ?? "";
      store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 7 }, "scaled it to 7");
    };
    return <button onClick={onClick}>scale</button>;
  }

  function DesignTitle() {
    const title = useStore(useDesignStore(), (state) => state.design.title);
    return <p>{title}</p>;
  }

  const mountAttempt = () =>
    render(
      <CanvasProviders
        scene={{ name: "scenario", scenarioId: FIXTURE_SCENARIO_ID, attempt: { kind: "unsaved" } }}
      >
        <ScaleFirstNode />
        <DesignTitle />
      </CanvasProviders>,
    );

  it("keeps an edit in the tab, under the scenario", async () => {
    const { unmount } = mountAttempt();

    await userEvent.click(screen.getByRole("button", { name: "scale" }));
    unmount();
    const attempt = readUnsavedAttempt(window.sessionStorage, FIXTURE_SCENARIO_ID);
    expect(attempt?.design.nodes[0]?.replicas).toBe(7);
  });

  it("opens where the tab left it", async () => {
    const design = createSeedDesign(() => crypto.randomUUID(), "Where the tab left it");
    writeUnsavedAttempt(window.sessionStorage, FIXTURE_SCENARIO_ID, {
      design,
      workload: undefined,
    });

    mountAttempt();

    expect(await screen.findByText("Where the tab left it")).toBeTruthy();
  });
});
