import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { toSoftTier } from "@/components/canvas/inspector/confidence-mark";
import { ParamLine, ParamPairLine } from "@/components/canvas/inspector/param-field";
import { SettingGrid } from "@/components/canvas/inspector/setting-line";
import { components } from "@/components/canvas/registry";

import type { ParamFigure } from "@/components/canvas/inspector/param-field";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { ProvenanceSource } from "kzkt/primitives";
import type { Param } from "kzkt/registry/component";

const NUMBER: Param = {
  key: "serviceTimeP50Ms",
  label: "Service time (p50)",
  kind: "number",
  unit: "ms",
  min: 1,
  max: 2000,
  step: 1,
  default: 12,
  affects: ["serviceTimeP50Ms"],
  help: "Own work only, excluding time spent waiting on its dependencies.",
};

const NUMBER_P99: Param = {
  ...NUMBER,
  key: "serviceTimeP99Ms",
  label: "Service time (p99)",
  default: 80,
  affects: ["serviceTimeP99Ms"],
};

const FRACTION: Param = {
  key: "hitRate",
  label: "Hit rate",
  kind: "number",
  unit: "share",
  min: 0,
  max: 0.99,
  step: 0.01,
  default: 0.85,
  affects: ["hitRate"],
  help: "Fraction of reads served from cache. A cache does not help writes.",
};

const ENUM: Param = {
  key: "consistency",
  label: "Consistency",
  kind: "enum",
  options: [
    { value: "eventual", label: "Eventual" },
    { value: "strong", label: "Strong" },
  ],
  default: "eventual",
};

const BOOLEAN: Param = {
  key: "multiAz",
  label: "Spread across zones",
  kind: "boolean",
  default: false,
};

const chooseSource = fn();

const figure = (
  spec: Param,
  value: ParamFigure["value"],
  provenance?: ProvenanceSource,
  confidence?: ParamFigure["confidence"],
): ParamFigure => ({
  spec,
  value,
  provenance,
  confidence,
  onChange: fn(),
  onClear: fn(),
  onSourceChange: chooseSource,
});

/** A number takes one column of the inspector's three, and a pair two. */
const ONE_COLUMN = "col-span-2";
const TWO_COLUMNS = "col-span-4 col-start-1";

const meta = {
  title: "Canvas/Inspector/ParamLine",
  component: ParamLine,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="ml-auto w-[384px] p-4">
        <SettingGrid columns={6}>
          <Story />
        </SettingGrid>
      </div>
    ),
  ],
  args: { figure: figure(NUMBER, undefined), columnClassName: ONE_COLUMN },
} satisfies Meta<typeof ParamLine>;

export default meta;

type Story = StoryObj<typeof meta>;

const panelOf = async (name: string): Promise<HTMLElement> =>
  within(document.body).findByRole("dialog", { name });

export const Number: Story = {};
export const Enum: Story = { args: { figure: figure(ENUM, undefined) } };
export const Boolean: Story = { args: { figure: figure(BOOLEAN, true) } };

export const EveryKind: Story = {
  render: () => (
    <>
      <ParamLine columnClassName={ONE_COLUMN} figure={figure(NUMBER, undefined)} />
      <ParamLine columnClassName={ONE_COLUMN} figure={figure(FRACTION, 0.6)} />
      <ParamLine columnClassName={ONE_COLUMN} figure={figure(ENUM, "strong")} />
      <ParamLine columnClassName={ONE_COLUMN} figure={figure(BOOLEAN, false)} />
    </>
  ),
};

/** The p50 and p99 of one time share a line. The unit is in the label, and each field names its quantile. */
export const APairOnOneLine: Story = {
  render: () => (
    <ParamPairLine
      columnClassName={TWO_COLUMNS}
      figures={[figure(NUMBER, undefined), figure(NUMBER_P99, 120)]}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByText("Service time (ms)")).toBeVisible();
    await expect(canvas.getByRole("spinbutton", { name: "Service time, p50" })).toBeVisible();
    await expect(canvas.getByRole("spinbutton", { name: "Service time, p99" })).toHaveValue("120");
  },
};

/**
 * Every figure a real component declares, straight from the corpus, so a line that stopped
 * rendering for a shipped component shows up here.
 */
export const FromTheCorpus: Story = {
  render: () => (
    <>
      {[...components.values()]
        .filter((component) => component.params.length > 0)
        .slice(0, 3)
        .flatMap((component) => component.params.map((spec) => ({ id: component.id, spec })))
        .map(({ id, spec }) => (
          <ParamLine
            key={`${id}:${spec.key}`}
            columnClassName={ONE_COLUMN}
            figure={figure(spec, undefined)}
          />
        ))}
    </>
  ),
};

/**
 * The help is in the panel beside the inspector, not under the field. A screen reader hears it as
 * the field's description.
 */
export const HelpIsInThePanel: Story = {
  args: { figure: figure(FRACTION, undefined) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = canvas.getByRole("spinbutton", { name: "Hit rate" });

    // Only the hidden copy a screen reader reads is in the line.
    await expect(canvas.getByText(/A cache does not help writes/)).toHaveClass("sr-only");
    await expect(field).toHaveAccessibleDescription(
      /A cache does not help writes. Source: Default/,
    );

    await userEvent.click(field);
    const panel = await panelOf("Hit rate");

    await expect(within(panel).getByText(/A cache does not help writes/)).toBeVisible();
    // The field shows the default already, so the panel does not name it again.
    await expect(within(panel).queryByText(/^Default: /)).toBeNull();
  },
};

/**
 * Tab from a field with a source goes into its panel, at the source in force. The arrow keys move
 * between the sources, Enter chooses one, and the next Tab leaves for the next field.
 */
export const TabReachesTheSource: Story = {
  render: () => (
    <>
      <ParamLine columnClassName={ONE_COLUMN} figure={figure(NUMBER, 20, "assumed")} />
      <ParamLine columnClassName={ONE_COLUMN} figure={figure(FRACTION, undefined)} />
    </>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    chooseSource.mockClear();

    await userEvent.click(canvas.getByRole("spinbutton", { name: "Service time (p50)" }));
    await userEvent.tab();
    const panel = await panelOf("Service time (p50)");
    const assumed = within(panel).getByRole("button", { name: "Filled in" });

    await expect(assumed).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(within(panel).getByRole("button", { name: "Measured" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(chooseSource).toHaveBeenCalledWith("measured");

    await userEvent.tab();
    await expect(canvas.getByRole("spinbutton", { name: "Hit rate" })).toHaveFocus();
  },
};

/** Escape in the panel returns to the field. Escape in the field closes the panel. */
export const EscapeReturnsThenCloses: Story = {
  args: { figure: figure(NUMBER, 20) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = canvas.getByRole("spinbutton", { name: "Service time (p50)" });

    await userEvent.click(field);
    await userEvent.tab();
    const panel = await panelOf("Service time (p50)");
    await expect(within(panel).getByRole("button", { name: "Assumed" })).toHaveFocus();

    await userEvent.keyboard("{Escape}");
    await expect(field).toHaveFocus();
    await expect(panel).toBeVisible();

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(within(document.body).queryByRole("dialog")).toBeNull());
    await expect(field).toHaveFocus();
  },
};

/**
 * How good the registry's number is, for the figures where the answer is soft. The field carries
 * the mark, and the panel says it in words. Resolved from a real component, so a registry that
 * re-tiers a figure moves this story with it.
 */
export const HowGoodTheNumberIs: Story = {
  render: () => {
    const cache = components.get("cache");
    return (
      <>
        {cache?.params.map((spec) => (
          <ParamLine
            key={spec.key}
            columnClassName={ONE_COLUMN}
            figure={figure(spec, undefined, undefined, toSoftTier(cache, spec, undefined))}
          />
        ))}
      </>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    // `cache` cites `hitRate` as an estimate, the softest thing the registry says.
    await expect(canvas.getByRole("spinbutton", { name: "Hit rate" })).toHaveAccessibleDescription(
      /Estimate\./,
    );
  },
};

/** The mark describes the registry's figure, so it goes the moment the design supplies its own. */
export const SetByTheDesignSaysNothing: Story = {
  render: () => {
    const cache = components.get("cache");
    const spec = cache?.params.find((each) => each.key === "hitRate");
    if (!cache || !spec) throw new Error("the registry should carry `cache` with a hit rate");

    return (
      <>
        <ParamLine
          columnClassName={ONE_COLUMN}
          figure={figure(spec, undefined, undefined, toSoftTier(cache, spec, undefined))}
        />
        <ParamLine
          columnClassName={ONE_COLUMN}
          figure={figure(spec, 0.42, undefined, toSoftTier(cache, spec, 0.42))}
        />
      </>
    );
  },
  play: async ({ canvasElement }) => {
    const [registry, stated] = within(canvasElement).getAllByRole("spinbutton", {
      name: "Hit rate",
    });

    await expect(registry).toHaveAccessibleDescription(/Estimate\./);
    await expect(stated).not.toHaveAccessibleDescription(/Estimate\./);
  },
};
