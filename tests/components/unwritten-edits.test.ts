import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it, vi } from "vitest";

import { createUnwrittenEdits } from "@/components/canvas/unwritten-edits";
import { createDesignStore } from "@/design/store";

const mount = () => {
  const design = buildSeedDesign(() => crypto.randomUUID());
  const nodeId = design.nodes[0]?.id ?? "";
  const workload = buildDefaultWorkload(nodeId);
  const store = createDesignStore(design, workload);
  const onNotApplied = vi.fn<(labels: readonly string[]) => void>();
  const unwritten = createUnwrittenEdits(store, onNotApplied);
  const setLabel = (label: string) => {
    store.getState().dispatch({ op: "setNodeLabel", nodeId, label }, "named the client");
  };
  const findLabel = () => store.getState().design.nodes[0]?.label;
  return { design, nodeId, workload, store, unwritten, onNotApplied, setLabel, findLabel };
};

describe("the edits that are not on disk", () => {
  it("are none once the text that has them arrived", () => {
    const { unwritten, setLabel } = mount();
    expect(unwritten.hasAny()).toBe(false);

    setLabel("one");
    const write = unwritten.buildWrite();
    expect(unwritten.hasAny()).toBe(true);
    write.markWritten();
    expect(unwritten.hasAny()).toBe(false);
  });

  it("are all of a log that somebody else started, such as an answer to a conflict", () => {
    const { design, nodeId, workload, store, unwritten, setLabel } = mount();
    setLabel("one");
    setLabel("two");
    unwritten.buildWrite().markWritten();

    const command = { op: "setReplicas", nodeId, replicas: 7 } as const;
    store
      .getState()
      .replay({ ...design, title: "Theirs" }, workload, [{ command, label: "scaled" }]);

    expect(unwritten.hasAny()).toBe(true);
  });

  it("are there where another log starts with no edit, such as moved cards that were kept", () => {
    const { design, nodeId, workload, store, unwritten } = mount();
    const layout = { ...design.layout, [nodeId]: { x: 4321, y: 88 } };
    store.getState().replay({ ...design, layout }, workload, []);

    expect(unwritten.hasAny()).toBe(true);
  });

  it("stay so when a write from before another version ends after it", () => {
    const { design, workload, store, unwritten, setLabel, findLabel } = mount();
    setLabel("one");
    const late = unwritten.buildWrite();
    unwritten.load({ design: { ...design, title: "Theirs" }, workload });
    late.markWritten();

    expect(unwritten.hasAny()).toBe(true);
    unwritten.load({ design: { ...design, title: "Theirs again" }, workload });
    expect(store.getState().design.title).toBe("Theirs again");
    expect(findLabel()).toBe("one");
  });
});
