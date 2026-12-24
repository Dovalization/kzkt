import { getNodeDisplayName } from "kzkt/design/display-name";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";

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
 * describe a shape `toSimpleWorkload` never produces.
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
  const scenario = buildScenarioRegistry().get(id);
  if (!scenario) throw new Error(`the corpus should carry \`${id}\``);
  return scenario;
};

/**
 * Derived from the starter rather than written out beside it. The list this
 * replaced was four hand-typed entries naming the four nodes `checkout.fan-out`
 * had at the time and the component names they resolved to — two things that
 * drift independently of the scenario, and both of which did.
 */
const entryOptionsFor = (scenario: Scenario) => {
  const components = buildComponentRegistry();
  const design = buildScenarioStarterDesign(scenario);

  return design.nodes.map((node) => ({
    value: node.id,
    label: getNodeDisplayName(node.id, design, components),
  }));
};

const CHECKOUT = scenarioOrThrow("checkout.fan-out");
const CHECKOUT_ENTRIES = entryOptionsFor(CHECKOUT);

/**
 * A read/write pair summing to one, which `toSimpleWorkload` collapses into
 * a single "entry point" row plus a split. Every shipped scenario is this shape.
 */
export const Simple: Story = {
  args: { scenario: CHECKOUT, entryOptions: CHECKOUT_ENTRIES },
};

/**
 * Three segments, which the simple form cannot describe — so the panel falls
 * back to listing them with their weave swatches.
 *
 * Reached by adding a segment to a corpus scenario rather than by authoring a
 * workload from scratch: the branch is unreachable from the shipped corpus, and
 * a hand-built scenario could easily be a shape the app never produces.
 */
export const PerRequestClass: Story = {
  args: {
    scenario: (() => {
      const scenario = scenarioOrThrow("checkout.fan-out");
      return {
        ...scenario,
        workload: {
          ...scenario.workload,
          requestClasses: [
            ...scenario.workload.requestClasses,
            {
              id: "nightly",
              label: "Nightly batch",
              entryNodeId: "orders",
              kind: "read" as const,
              traffic: { rps: 400 },
            },
          ],
        },
      };
    })(),
    entryOptions: CHECKOUT_ENTRIES,
  },
};
