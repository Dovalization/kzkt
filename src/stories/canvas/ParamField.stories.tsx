import { fn } from "storybook/test";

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
  args: { onChange: fn() },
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
  help: "Own work only, excluding time spent waiting on downstream calls.",
};

const FRACTION: Param = {
  key: "hitRate",
  label: "Hit rate",
  kind: "number",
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
          <Section key={component.id} title={component.name} hint={component.id} stacked>
            {component.params.map((spec) => (
              <ParamField {...args} key={spec.key} spec={spec} value={undefined} />
            ))}
          </Section>
        ))}
    </div>
  ),
};

/**
 * The badge that makes the sizing claim per-figure rather than a mode.
 *
 * `ROADMAP.md`: on registry defaults the tool reasons, and on measured figures
 * it sizes. A reader who cannot tell one field from the other has to take the
 * whole design on trust, which is the mode this replaced — so the two sources
 * are drawn beside the label, and an unsourced field says nothing rather than
 * claiming to be a guess.
 */
export const WhereTheNumberCameFrom: Story = {
  args: { spec: NUMBER, value: undefined, provenance: undefined },
  render: (args) => (
    <div className="flex flex-col gap-4">
      <ParamField {...args} spec={NUMBER} value={5} provenance="measured" />
      <ParamField {...args} spec={NUMBER} value={800} provenance="derived" />
      <ParamField {...args} spec={NUMBER} value={undefined} provenance={undefined} />
    </div>
  ),
};
