import { expect, fn, userEvent, within } from "storybook/test";

import { toSoftTier } from "@/components/canvas/inspector/confidence-mark";
import { ParamField } from "@/components/canvas/inspector/param-field";
import { components } from "@/components/canvas/registry";

import { Section } from "../design-system/scaffold";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Param } from "kzkt/registry/component";

/**
 * One editable property of a node, whatever kind it is.
 *
 * `Param` is a discriminated union of four, and this is the one place the
 * frame branches on it — so a contributor adding a param to a YAML file gets a
 * working control without touching React. That is the whole contract:
 * contributors set numbers, they never write behaviour.
 *
 * The `text` arm is the odd one and the boundary worth naming. Free text never
 * reaches the solver — it is the bridge to the language layer, read by a grader
 * and ignored by the maths. Keeping that line sharp is what stops LLM
 * plausibility leaking into the numbers.
 *
 * `value: undefined` means the registry default is in force. Design params are
 * sparse — only what somebody touched — so a resolved default is never written
 * into a document.
 */
const meta = {
  title: "Canvas/Inspector/ParamField",
  component: ParamField,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="w-[340px]">
        <Story />
      </div>
    ),
  ],
  args: { onChange: fn(), onClear: fn(), onSourceChange: fn(), confidence: undefined },
} satisfies Meta<typeof ParamField>;

export default meta;

type Story = StoryObj<typeof meta>;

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

const TEXT: Param = {
  key: "notes",
  label: "Implementation notes",
  kind: "text",
  multiline: true,
  placeholder: "Runtime, framework, connection pool sizing...",
};

export const Number: Story = { args: { spec: NUMBER, value: undefined, provenance: undefined } };
export const Enum: Story = { args: { spec: ENUM, value: undefined, provenance: undefined } };
export const Boolean: Story = { args: { spec: BOOLEAN, value: true, provenance: undefined } };
export const Text: Story = { args: { spec: TEXT, value: undefined, provenance: undefined } };

export const EveryKind: Story = {
  args: { spec: NUMBER, value: undefined, provenance: undefined },
  render: (args) => (
    <div className="flex flex-col gap-4">
      <ParamField {...args} spec={NUMBER} value={undefined} />
      <ParamField {...args} spec={FRACTION} value={0.6} />
      <ParamField {...args} spec={ENUM} value="strong" />
      <ParamField {...args} spec={BOOLEAN} value={false} />
      <ParamField {...args} spec={TEXT} value={undefined} />
    </div>
  ),
};

/**
 * Every param a real component declares, straight from the corpus — so a field
 * that stopped rendering for a shipped component shows up here rather than in
 * a hand-written sample that agrees with itself.
 */
export const FromTheCorpus: Story = {
  args: { spec: NUMBER, value: undefined, provenance: undefined },
  render: (args) => (
    <div className="flex flex-col">
      {[...components.values()]
        .filter((component) => component.params.length > 0)
        .slice(0, 3)
        .map((component) => (
          <Section key={component.id} title={component.title} hint={component.id} stacked>
            {component.params.map((spec) => (
              <ParamField {...args} key={spec.key} spec={spec} value={undefined} />
            ))}
          </Section>
        ))}
    </div>
  ),
};

/**
 * The word that makes the sizing claim per-figure rather than a mode.
 *
 * `ROADMAP.md`: on registry defaults the tool reasons, and on measured figures
 * it sizes. A user who cannot tell one field from the other has to take the
 * whole design on trust, which is the mode this replaced — so each figure
 * names its source beside the label, and the word is the menu that changes it.
 * ADR-040 has the five sources. How good the registry's own number is, is the
 * story below.
 */
export const WhereTheNumberCameFrom: Story = {
  args: { spec: NUMBER, value: undefined, provenance: undefined },
  render: (args) => (
    <div className="flex flex-col gap-4">
      <ParamField {...args} spec={NUMBER} value={5} provenance="measured" />
      <ParamField {...args} spec={NUMBER} value={800} provenance="derived" />
      <ParamField {...args} spec={NUMBER} value={20} provenance="assumed" />
      <ParamField {...args} spec={NUMBER} value={30} provenance={undefined} />
      <ParamField {...args} spec={NUMBER} value={undefined} provenance={undefined} />
    </div>
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const [measured, derived, assumed, stated, registryDefault] = canvas.getAllByRole("button", {
      name: /^Options for Service time \(p50\)/,
    });

    await expect(measured).toHaveAccessibleName("Options for Service time (p50): measured");
    await expect(derived).toHaveAccessibleName("Options for Service time (p50): derived");
    await expect(assumed).toHaveAccessibleName("Options for Service time (p50): assumed");
    await expect(stated).toHaveAccessibleName("Options for Service time (p50): stated");
    await expect(registryDefault).toHaveAccessibleName("Options for Service time (p50): default");

    if (!assumed) throw new Error("the story should render an assumed figure");
    await userEvent.click(assumed);
    // The popover is in a portal, so the page holds it and the canvas does not.
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole("radio", { name: /^Measured/ }));

    await expect(args.onSourceChange).toHaveBeenCalledWith("measured");
  },
};

/**
 * How good the registry's number is, for the fields where the answer is soft.
 *
 * The other half of the pair above, and the half that was missing: `confidence`
 * is authored on 93 figures across the corpus and was rendered nowhere, so
 * every number read as equally solid. Only `rule-of-thumb` and `estimate` are
 * marked — a mark on all four tiers would be on almost every field, and one
 * that is always there carries nothing.
 *
 * Resolved from a real component rather than hand-written, so a registry that
 * re-tiers a figure moves this story with it.
 */
export const HowGoodTheNumberIs: Story = {
  args: { spec: NUMBER, value: undefined, provenance: undefined },
  render: (args) => {
    const store = components.get("sql-store");
    const cache = components.get("cache");

    return (
      <div className="flex flex-col gap-4">
        {store?.params.map((spec) => (
          <ParamField
            {...args}
            key={spec.key}
            spec={spec}
            value={undefined}
            confidence={toSoftTier(store, spec, undefined)}
          />
        ))}
        {cache?.params.map((spec) => (
          <ParamField
            {...args}
            key={spec.key}
            spec={spec}
            value={undefined}
            confidence={toSoftTier(cache, spec, undefined)}
          />
        ))}
      </div>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    // `cache` cites `hitRate` as an estimate, which is the softest thing
    // the registry says and the one a user most needs warned about.
    await expect(canvas.getByText("estimate")).toBeInTheDocument();
  },
};

/**
 * The mark describes the REGISTRY's figure, so it goes the moment the design
 * supplies its own — otherwise it would be rating a number nobody in the
 * registry wrote. That is why `toSoftTier` takes the value at all.
 */
export const SetByTheDesignSaysNothing: Story = {
  args: { spec: NUMBER, value: undefined, provenance: undefined },
  render: (args) => {
    const cache = components.get("cache");
    const spec = cache?.params[0];
    if (!cache || !spec) throw new Error("the registry should carry `cache` with a param");

    return (
      <div className="flex flex-col gap-4">
        <ParamField
          {...args}
          spec={spec}
          value={undefined}
          confidence={toSoftTier(cache, spec, undefined)}
        />
        <ParamField {...args} spec={spec} value={0.42} confidence={toSoftTier(cache, spec, 0.42)} />
      </div>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    // One field, not two: the set one has nothing to say about the registry.
    await expect(canvas.getAllByText("estimate")).toHaveLength(1);
  },
};

/**
 * A help text of more than one sentence shows its first, under the field. The ⋯ beside the label
 * opens the whole text, above the choice of source.
 */
export const LongHelpShowsItsFirstSentence: Story = {
  args: { spec: FRACTION, value: undefined, provenance: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByText("Fraction of reads served from cache.")).toBeVisible();
    await expect(canvas.queryByText(/A cache does not help writes/)).toBeNull();

    await userEvent.click(canvas.getByRole("button", { name: "Options for Hit rate: default" }));

    await expect(
      await within(document.body).findByText(/A cache does not help writes/),
    ).toBeVisible();
  },
};

/** A help text of one sentence is all under the field, so the ⋯ holds only the source. */
export const OneSentenceHelpStaysUnderTheField: Story = {
  args: { spec: NUMBER, value: undefined, provenance: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const help = "Own work only, excluding time spent waiting on its dependencies.";

    await expect(canvas.getByText(help)).toBeVisible();
    await userEvent.click(
      canvas.getByRole("button", { name: /^Options for Service time \(p50\)/ }),
    );
    const popup = await within(document.body).findByRole("dialog");

    await expect(within(popup).getByRole("radio", { name: /^Default/ })).toBeChecked();
    await expect(within(popup).queryByText(help)).toBeNull();
  },
};
