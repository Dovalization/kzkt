import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createScenarioSeedDesign } from "kzkt/design/new-design";
import { loadComponentRegistry, loadScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign, useDesignStore } from "@/components/canvas/design-provider";
import { NodePanel } from "@/components/canvas/inspector/node-panel";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";

import type { CanvasScene } from "@/app/scenes";
import type { Design, NodeInstance } from "kzkt/design/design";

/**
 * `Node.autoscale` reached the solver from Phase 46 and no control could write
 * one. These pin the field that fixed that, and the sparseness it has to keep:
 * off is the ABSENCE of the key, never a policy meaning "no".
 */
const scene = (design: Design): CanvasScene => ({
  name: "design",
  design: { id: "design-id", design, workload: undefined },
});

const seeded = (): Design => {
  const scenario = loadScenarioRegistry().get(FIXTURE_SCENARIO_ID);
  if (!scenario) throw new Error(`the corpus should carry \`${FIXTURE_SCENARIO_ID}\``);
  return { ...createScenarioSeedDesign(scenario), scenarioId: undefined };
};

const components = loadComponentRegistry();

/** Reads the live document, so an assertion cannot pass against a stale mount. */
function AutoscaleProbe({ nodeId }: { nodeId: string }) {
  const node = useDesign((state) => state.design.nodes.find((candidate) => candidate.id === nodeId));
  return (
    <output>{node?.autoscale === undefined ? "fixed" : `to ${node.autoscale.maxReplicas}`}</output>
  );
}

function Harness({ design, nodeId }: { design: Design; nodeId: string }) {
  return (
    <CanvasProviders scene={scene(design)}>
      <AutoscaleProbe nodeId={nodeId} />
      <PanelFor nodeId={nodeId} />
    </CanvasProviders>
  );
}

function PanelFor({ nodeId }: { nodeId: string }) {
  const node = useDesign((state) => state.design.nodes.find((candidate) => candidate.id === nodeId));
  if (!node) throw new Error(`no node \`${nodeId}\``);

  const component = components.get(node.component);
  if (!component) throw new Error(`no component \`${node.component}\``);

  return <NodePanel node={node} component={component} state={undefined} />;
}

/** A node the starter left on a fixed fleet, so ticking is the change. */
const fixedNode = (design: Design): NodeInstance => {
  const node = design.nodes.find((candidate) => candidate.autoscale === undefined);
  if (!node) throw new Error("the starter should carry at least one fixed fleet");
  return node;
};

/** And one it autoscales, so unticking is. */
const scaledNode = (design: Design): NodeInstance => {
  const node = design.nodes.find((candidate) => candidate.autoscale !== undefined);
  if (!node) throw new Error("the starter should carry at least one autoscaled fleet");
  return node;
};

describe("the autoscale field", () => {
  it("the starter declares policies the panel can now show", () => {
    const design = seeded();
    // If this ever fails the fixture changed, and three of the assertions below
    // would be testing a case the corpus no longer has.
    expect(design.nodes.some((node) => node.autoscale !== undefined)).toBe(true);
    expect(design.nodes.some((node) => node.autoscale === undefined)).toBe(true);
  });

  it("shows a declared ceiling rather than an empty box", () => {
    const design = seeded();
    const node = scaledNode(design);

    render(<Harness design={design} nodeId={node.id} />);

    expect(screen.getByRole("checkbox", { name: /autoscales with load/i })).toBeChecked();
    expect(screen.getByRole("textbox", { name: /ceiling/i })).toHaveValue(
      node.autoscale?.maxReplicas.toString() ?? "",
    );
  });

  it("writes a policy when ticked, and removes the key when unticked", async () => {
    const user = userEvent.setup();
    const design = seeded();
    const node = fixedNode(design);

    render(<Harness design={design} nodeId={node.id} />);
    expect(screen.getByRole("status")).toHaveTextContent("fixed");

    await user.click(screen.getByRole("checkbox", { name: /autoscales with load/i }));
    // Four times the floor, which the field documents as a starting point.
    expect(screen.getByRole("status")).toHaveTextContent(`to ${node.replicas * 4}`);

    await user.click(screen.getByRole("checkbox", { name: /autoscales with load/i }));
    expect(screen.getByRole("status")).toHaveTextContent("fixed");
  });

  it("leaves the document alone while a ceiling is half-typed", async () => {
    const user = userEvent.setup();
    const design = seeded();
    const node = scaledNode(design);
    const declared = node.autoscale?.maxReplicas ?? 0;

    render(<Harness design={design} nodeId={node.id} />);

    const ceiling = screen.getByRole("textbox", { name: /ceiling/i });
    await user.clear(ceiling);
    // An empty box parses to nothing, so the policy must not move.
    expect(screen.getByRole("status")).toHaveTextContent(`to ${declared}`);

    await user.type(ceiling, "18");
    expect(screen.getByRole("status")).toHaveTextContent("to 18");
  });

  it("keeps `targetUtilisation` absent unless it is typed", async () => {
    const user = userEvent.setup();
    const design = seeded();
    const node = fixedNode(design);
    const store = { current: undefined as ReturnType<typeof useDesignStore> | undefined };

    function Capture() {
      store.current = useDesignStore();
      return null;
    }

    render(
      <CanvasProviders scene={scene(design)}>
        <Capture />
        <PanelFor nodeId={node.id} />
      </CanvasProviders>,
    );

    await user.click(screen.getByRole("checkbox", { name: /autoscales with load/i }));

    const written = () =>
      store.current?.getState().design.nodes.find((candidate) => candidate.id === node.id)
        ?.autoscale;

    // The placeholder states the default; the document does not carry it.
    expect(written()).toEqual({ maxReplicas: node.replicas * 4 });
    expect(screen.getByRole("textbox", { name: /holds at/i })).toHaveValue("");

    await user.type(screen.getByRole("textbox", { name: /holds at/i }), "55");
    expect(written()?.targetUtilisation).toBeCloseTo(0.55, 5);

    await act(async () => {
      await user.clear(screen.getByRole("textbox", { name: /holds at/i }));
    });
    expect(written()).toEqual({ maxReplicas: node.replicas * 4 });
  });
});
