import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { afterEach, describe, expect, it, vi } from "vitest";

import { runWithUndoToast, showNotReversed } from "@/components/canvas/undo-toast";
import { toast } from "@/components/ui/toast";
import { createDesignStore } from "@/design/store";

import type { Design } from "kzkt/design/design";

const design: Design = {
  title: "One store",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "store", componentId: "sql-store", replicas: 1 },
  ],
  edges: [],
};

const setReplicas = (store: ReturnType<typeof createDesignStore>, replicas: number) => () => {
  store
    .getState()
    .dispatch(
      { op: "setReplicas", nodeId: "store", replicas },
      `set replicas to ${replicas.toString()}`,
    );
};

const getReplicas = (store: ReturnType<typeof createDesignStore>): number | undefined =>
  store.getState().design.nodes.find((node) => node.id === "store")?.replicas;

const spyOnToasts = () => {
  const add = vi.spyOn(toast, "add").mockReturnValue("toast-id");
  const close = vi.spyOn(toast, "close").mockImplementation(() => undefined);
  const pressUndo = (): void => {
    const onClick = add.mock.calls[0]?.[0].actionProps?.onClick;
    if (!onClick) throw new Error("the toast should offer Undo");
    onClick({} as never);
  };
  return { add, close, pressUndo };
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a toast for an edit that cannot be reversed", () => {
  it.each([
    [
      { direction: "undo", editLabel: "named Orders", hasNext: true },
      'Could not undo "named Orders"',
      "Press undo again to undo the edit before it.",
    ],
    [
      { direction: "redo", editLabel: "named Orders", hasNext: true },
      'Could not redo "named Orders"',
      "Press redo again to redo the edit after it.",
    ],
    [
      { direction: "undo", editLabel: "named Orders", hasNext: false },
      'Could not undo "named Orders"',
      undefined,
    ],
  ] as const)(
    "names the edit, and the way on where there is one: %o",
    (edit, title, description) => {
      const { add } = spyOnToasts();
      showNotReversed(edit);

      expect(add).toHaveBeenCalledWith(
        expect.objectContaining({ title, description, type: "error" }),
      );
    },
  );

  it("puts a long label on a line of its own, and keeps it out of the title", () => {
    const { add } = spyOnToasts();
    const editLabel = "set the replicas of the payment service";

    showNotReversed({ direction: "undo", editLabel, hasNext: false });

    const [message] = add.mock.calls[0] ?? [];
    expect(message?.title).toBe("Could not undo the edit");
    expect(JSON.stringify(message?.description)).toContain("payment service");
  });
});

describe("a toast that offers to undo an edit", () => {
  it("names the edit, and its Undo reverses every entry the edit added", () => {
    const store = createDesignStore(design, buildDefaultWorkload("client"));
    const { add, pressUndo } = spyOnToasts();

    runWithUndoToast(
      store,
      () => {
        setReplicas(store, 2)();
        setReplicas(store, 3)();
      },
      { title: "Three replicas." },
    );

    expect(add).toHaveBeenCalledWith(expect.objectContaining({ title: "Three replicas." }));
    pressUndo();
    expect(getReplicas(store)).toBe(1);
  });

  it("closes once a later edit makes its Undo stale, and that Undo then changes nothing", () => {
    const store = createDesignStore(design, buildDefaultWorkload("client"));
    const { close, pressUndo } = spyOnToasts();

    runWithUndoToast(store, setReplicas(store, 2), { title: "Two replicas." });
    expect(close).not.toHaveBeenCalled();

    setReplicas(store, 5)();
    expect(close).toHaveBeenCalledWith("toast-id");
    pressUndo();
    expect(getReplicas(store)).toBe(5);
  });

  it("closes when the edit is undone from somewhere else", () => {
    const store = createDesignStore(design, buildDefaultWorkload("client"));
    const { close } = spyOnToasts();

    runWithUndoToast(store, setReplicas(store, 2), { title: "Two replicas." });
    store.getState().undo();

    expect(close).toHaveBeenCalledWith("toast-id");
  });

  it("shows nothing for an edit that adds no entry", () => {
    const store = createDesignStore(design, buildDefaultWorkload("client"));
    const { add } = spyOnToasts();

    runWithUndoToast(store, () => undefined, { title: "Nothing." });

    expect(add).not.toHaveBeenCalled();
  });
});
