import { loadScenarioRegistry } from "kzkt/registry/loader";

import { ScenarioWorkloadPanel } from "@/components/canvas/inspector/scenario-workload-panel";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Scenario } from "kzkt/scenario/scenario";

/**
 * The workload as facts rather than fields, while a scenario answers for it.
 *
 * Rows rather than the editable panel's stacked labels: a select earns its own
 * line because you can open it, and a number you cannot change does not.
 * Disabled controls were the alternative and read as something to try.
 *
 * The scenario is the real one from the corpus — a workload invented here could
 * describe a shape `simpleWorkloadFrom` never produces.
 */
const meta = {
  title: "Canvas/Inspector/ScenarioWorkloadPanel",
  component: ScenarioWorkloadPanel,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="w-(--inspector-width) border border-border bg-card p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ScenarioWorkloadPanel>;

export default meta;

type Story = StoryObj<typeof meta>;

const scenarioOrThrow = (id: string): Scenario => {
  const scenario = loadScenarioRegistry().get(id);
  if (!scenario) throw new Error(`the corpus should carry \`${id}\``);
  return scenario;
};

const SOURCES = [
  { id: "client", label: "Client" },
  { id: "edge", label: "Load Balancer" },
  { id: "orders", label: "App Server" },
  { id: "records", label: "NoSQL Store" },
];

/**
 * A read/write pair summing to one, which `simpleWorkloadFrom` collapses into
 * a single "enters at" row plus a split. Every shipped scenario is this shape.
 */
export const Simple: Story = {
  args: { scenario: scenarioOrThrow("checkout.fan-out"), sourceOptions: SOURCES },
};

/**
 * Three segments, which the simple form cannot describe — so the panel falls
 * back to listing them with their weave swatches.
 *
 * Reached by adding a segment to a corpus scenario rather than by authoring a
 * workload from scratch: the branch is unreachable from the shipped corpus, and
 * a hand-built scenario could easily be a shape the app never produces.
 */
export const Segmented: Story = {
  args: {
    scenario: (() => {
      const scenario = scenarioOrThrow("checkout.fan-out");
      return {
        ...scenario,
        workload: {
          ...scenario.workload,
          segments: [
            ...scenario.workload.segments,
            {
              id: "nightly",
              label: "Nightly batch",
              source: "orders",
              kind: "read" as const,
              rate: { rps: 400 },
            },
          ],
        },
      };
    })(),
    sourceOptions: SOURCES,
  },
};
