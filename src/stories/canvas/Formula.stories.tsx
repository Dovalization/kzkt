import { expect, within } from "storybook/test";

import { Formula } from "@/components/canvas/inspector/formula";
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
 * panel is what that buys: a user can disagree with a number and see exactly
 * which term to argue with.
 *
 * Every derivation here is a REAL one, lifted from a solve of the seeded
 * design. A hand-written equation would be the one thing this panel must never
 * show — a plausible explanation that no solver produced.
 */
const meta = {
  title: "Canvas/Inspector/Formula",
  component: Formula,
  tags: ["autodocs"],
  decorators: [
    canvasHarness({ className: "w-(--inspector-width) border border-border bg-card p-4" }),
  ],
} satisfies Meta<typeof Formula>;

export default meta;

type Story = StoryObj<typeof meta>;

const traceOrThrow = (id: string, trafficFactor: number): Derivation => {
  const trace = solveSeeded(trafficFactor).nodes[id]?.derivation;
  if (!trace) throw new Error(`the solve should carry a trace for \`${id}\``);
  return trace;
};

const ceilingDerivationOrThrow = (id: string, trafficFactor: number): Derivation => {
  const ceilingDerivation = solveSeeded(trafficFactor).nodes[id]?.ceilingDerivation;
  if (!ceilingDerivation)
    throw new Error(`the solve should carry a ceiling derivation for \`${id}\``);
  return ceilingDerivation;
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
    resultUnit: "percent",
    component: componentOrThrow("app-server"),
  },
};

/** The same node at twelve times the traffic, so the terms carry different weight. */
export const UnderLoad: Story = {
  args: {
    derivation: traceOrThrow(NODE.orders, 12),
    resultUnit: "percent",
    component: componentOrThrow("app-server"),
  },
};

/**
 * A datastore, whose contributing edges are the interesting half — the
 * per-edge shares are clickable, which is how a user gets from a number back
 * to the thing that caused it.
 */
export const Datastore: Story = {
  args: {
    derivation: traceOrThrow(NODE.records, 4),
    resultUnit: "percent",
    component: componentOrThrow("nosql-store"),
  },
};

/**
 * `replicaCapacityRps` is the figure every bottleneck turns on and a rule of thumb
 * on fourteen of the sixteen components that state it, so the equation's own
 * inputs are where saying so changes what a user does with the answer.
 */
export const ATermThatIsAGuess: Story = {
  args: {
    derivation: traceOrThrow(NODE.orders, 4),
    resultUnit: "percent",
    component: componentOrThrow("app-server"),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByText("≈ rule of thumb")).toBeInTheDocument();
  },
};

/**
 * The rate a full thread pool lets through, where it binds. The pool wait names
 * the call that holds the most threads, and selects it: the ledger write, not
 * the history read that comes first in the file.
 */
export const ThreadPoolCeiling: Story = {
  args: {
    derivation: ceilingDerivationOrThrow(NODE.orders, 12),
    resultUnit: "rps",
    component: componentOrThrow("app-server"),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByRole("heading", { name: "Formula" })).toBeInTheDocument();
    await expect(canvas.getByText("Result").nextSibling).toHaveTextContent("5.3k rps");
    const edge = canvas.getByRole("button", { name: "Checkout API to Order ledger" });
    await expect(edge.parentElement).toHaveTextContent("Pool wait · Checkout API to Order ledger");
  },
};

const BREAKS_AFTER = "=/÷×+−,";

/** The characters at which a line begins, found from where each one is drawn. */
const lineStartIndexes = (paragraph: HTMLElement): number[] => {
  const text = paragraph.firstChild;
  if (!text || text.nodeType !== Node.TEXT_NODE) throw new Error("the equation should be one text");
  const range = document.createRange();
  const tops = Array.from({ length: text.textContent?.length ?? 0 }, (_, index) => {
    range.setStart(text, index);
    range.setEnd(text, index + 1);
    return range.getBoundingClientRect().top;
  });

  return tops.flatMap((top, index) => (top > (tops[index - 1] ?? -Infinity) + 2 ? [index] : []));
};

/**
 * The panel at half its width, so that the formula has to wrap. A line ends after an
 * operator, never inside the words of a term.
 */
export const FormulaWrapsAfterAnOperator: Story = {
  args: {
    derivation: traceOrThrow(NODE.orders, 1),
    resultUnit: "percent",
    component: componentOrThrow("app-server"),
  },
  decorators: [
    (Story) => (
      <div className="w-40">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const paragraph = within(canvasElement).getByText(/^utilisation/);
    const content = paragraph.textContent ?? "";
    const starts = lineStartIndexes(paragraph);

    await expect(starts.length).toBeGreaterThan(1);
    for (const start of starts.slice(1)) {
      const lineEnd = content.slice(0, start).trimEnd().slice(-1);
      await expect(BREAKS_AFTER).toContain(lineEnd);
    }
  },
};
