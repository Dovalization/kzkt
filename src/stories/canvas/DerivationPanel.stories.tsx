import { expect, within } from "storybook/test";

import { DerivationPanel } from "@/components/canvas/inspector/derivation-panel";
import { components } from "@/components/canvas/registry";

import { canvasHarness, NODE, solveSeeded } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Derivation } from "kzkt/simulation/output";

/**
 * How a number was arrived at — the equation, its named terms, and the edges
 * that fed it.
 *
 * The solver emits one of these per node from the start rather than only the
 * final figure, because retrofitting a trace means re-running instrumented, by
 * which point the trace and the computation have already drifted apart. This
 * panel is what that buys: a reader can disagree with a number and see exactly
 * which term to argue with.
 *
 * Every derivation here is a REAL one, lifted from a solve of the seeded
 * design. A hand-written equation would be the one thing this panel must never
 * show — a plausible explanation that no solver produced.
 */
const meta = {
  title: "Canvas/Inspector/DerivationPanel",
  component: DerivationPanel,
  tags: ["autodocs"],
  decorators: [
    canvasHarness({ className: "w-(--inspector-width) border border-border bg-card p-4" }),
  ],
} satisfies Meta<typeof DerivationPanel>;

export default meta;

type Story = StoryObj<typeof meta>;

const traceOrThrow = (id: string, trafficFactor: number): Derivation => {
  const trace = solveSeeded(trafficFactor).nodes[id]?.trace;
  if (!trace) throw new Error(`the solve should carry a trace for \`${id}\``);
  return trace;
};

/**
 * The component behind a seeded node, for the confidence mark beside a term
 * that names one of its registry figures.
 */
const componentOrThrow = (componentId: string): ComponentDefinition => {
  const component = components.get(componentId);
  if (!component) throw new Error(`the registry should carry \`${componentId}\``);
  return component;
};

/** An app server keeping up. */
export const Healthy: Story = {
  args: {
    derivation: traceOrThrow(NODE.orders, 1),
    component: componentOrThrow("compute.app_server"),
  },
};

/** The same node at twelve times the traffic, so the terms carry different weight. */
export const UnderLoad: Story = {
  args: {
    derivation: traceOrThrow(NODE.orders, 12),
    component: componentOrThrow("compute.app_server"),
  },
};

/**
 * A datastore, whose contributing edges are the interesting half — the
 * per-edge shares are clickable, which is how a reader gets from a number back
 * to the thing that caused it.
 */
export const Datastore: Story = {
  args: {
    derivation: traceOrThrow(NODE.records, 4),
    component: componentOrThrow("storage.nosql"),
  },
};

/**
 * `rpsPerReplica` is the figure every bottleneck turns on and a rule of thumb
 * on fourteen of the sixteen components that state it, so the equation's own
 * inputs are where saying so changes what a reader does with the answer.
 */
export const ATermThatIsAGuess: Story = {
  args: {
    derivation: traceOrThrow(NODE.orders, 4),
    component: componentOrThrow("compute.app_server"),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByText("rule of thumb")).toBeInTheDocument();
  },
};
