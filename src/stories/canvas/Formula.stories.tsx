import { expect, within } from "storybook/test";

import { FormulaBlock, WhereItCameFrom } from "@/components/canvas/inspector/formula";

import { canvasHarness, NODE, solveSeeded } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Derivation } from "kzkt/simulation/output";

/**
 * How a number was arrived at: the formula in words, and under it the same with the figures and the
 * result. The edges that fed it follow, in the panel of utilisation.
 *
 * Every derivation here is a REAL one, lifted from a solve of the seeded
 * design. A hand-written equation would be the one thing this panel must never
 * show — a plausible explanation that no solver produced.
 */
const meta = {
  title: "Canvas/Inspector/Formula",
  component: FormulaBlock,
  tags: ["autodocs"],
  decorators: [
    canvasHarness({ className: "w-(--inspector-width) border border-border bg-card p-4" }),
  ],
} satisfies Meta<typeof FormulaBlock>;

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

/** An app server keeping up. */
export const Healthy: Story = {
  args: {
    derivation: traceOrThrow(NODE.orders, 1),
    resultUnit: "percent",
  },
};

/** The same node at twelve times the traffic, so the terms carry different weight. */
export const UnderLoad: Story = {
  args: {
    derivation: traceOrThrow(NODE.orders, 12),
    resultUnit: "percent",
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
  },
  render: (args) => (
    <>
      <FormulaBlock {...args} />
      <WhereItCameFrom derivation={args.derivation} />
    </>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByRole("heading", { name: "Where it came from" })).toBeInTheDocument();
  },
};

/**
 * The rate a full thread pool lets through, where it binds. Its times are means and say so, and the
 * figures under the words give the result that the panel prints.
 */
export const ThreadPoolCeiling: Story = {
  args: {
    derivation: ceilingDerivationOrThrow(NODE.orders, 12),
    resultUnit: "rps",
  },
  play: async ({ canvasElement }) => {
    const [words, numbers] = canvasElement.querySelectorAll("[data-slot=formula-block] p");

    await expect(words).toHaveTextContent(/^threads \/ \(mean own work \+ mean call wait/);
    await expect(numbers).toHaveTextContent(/= 5\.3k rps$/);
  },
};

const BREAKS_AFTER = "=/÷×+−,";

const listTexts = (node: Node): Text[] =>
  node instanceof Text ? [node] : [...node.childNodes].flatMap(listTexts);

/** The characters at which a line begins, found from where each one is drawn. */
const lineStartIndexes = (paragraph: HTMLElement): number[] => {
  const range = document.createRange();
  const tops = listTexts(paragraph).flatMap((text) =>
    Array.from({ length: text.length }, (_, index) => {
      range.setStart(text, index);
      range.setEnd(text, index + 1);
      return range.getBoundingClientRect().top;
    }),
  );

  return tops.flatMap((top, index) => (top > (tops[index - 1] ?? -Infinity) + 2 ? [index] : []));
};

/**
 * The panel at half its width, so that the formula has to wrap. A line ends after an operator, or
 * before "=", never after it, inside a figure or inside the words of a term.
 */
export const FormulaWrapsAfterAnOperator: Story = {
  args: {
    derivation: traceOrThrow(NODE.orders, 1),
    resultUnit: "percent",
  },
  decorators: [
    (Story) => (
      <div className="w-40">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const paragraph = canvasElement.querySelector<HTMLElement>(
      "[data-slot=formula-block] p:last-child",
    );
    if (!paragraph) throw new Error("the formula should have a line of figures");
    const content = paragraph.textContent ?? "";
    const starts = lineStartIndexes(paragraph);

    await expect(starts.length).toBeGreaterThan(1);
    for (const start of starts.slice(1)) {
      const lineEnd = content.slice(0, start).trimEnd().slice(-1);
      const isBeforeTheResult = content.slice(start).trimStart().startsWith("=");
      await expect(lineEnd).not.toBe("=");
      if (!isBeforeTheResult) await expect(BREAKS_AFTER).toContain(lineEnd);
    }
  },
};
