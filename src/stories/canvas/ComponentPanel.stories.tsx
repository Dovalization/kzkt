import { expect, userEvent, within } from "storybook/test";

import { ComponentPanel } from "@/components/canvas/inspector/component-panel";
import { components } from "@/components/canvas/registry";

import type { ComponentPanelPlace } from "@/components/canvas/inspector/component-panel";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

interface PanelOfProps {
  componentId: string;
  place: ComponentPanelPlace;
}

/** A component from the corpus, in a panel the width of the inspector. */
function PanelOf({ componentId, place }: PanelOfProps) {
  const component = components.get(componentId);
  if (!component) throw new Error(`the registry should hold ${componentId}`);

  return (
    <div className="w-80 border-l border-border bg-card">
      <ComponentPanel component={component} place={place} />
    </div>
  );
}

const meta = {
  title: "Canvas/Inspector/ComponentPanel",
  component: PanelOf,
} satisfies Meta<typeof PanelOf>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The palette covers the inspector, so the whole summary shows and a line says what the marks mean. */
export const InThePalette: Story = {
  args: { componentId: "app-server", place: "palette" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByRole("heading", { name: "App server" })).toBeVisible();
    await expect(canvas.getByText("Compute")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "More" })).toBeNull();
    await expect(canvas.getByText(/Most of what saturates/)).toBeVisible();
    await expect(canvas.getByRole("heading", { name: "Defaults, per replica" })).toBeVisible();
    await expect(canvas.getByText(/marks a rule of thumb or an estimate/)).toBeVisible();
    await expect(canvas.getByText(/^For example Kubernetes Deployment/)).toBeVisible();
  },
};

/** Beside a node's header, "More" opens the rest of the summary in place. */
export const BesideTheHeader: Story = {
  args: { componentId: "app-server", place: "header" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.queryByText(/Most of what saturates/)).toBeNull();
    await expect(canvas.queryByText(/marks a rule of thumb or an estimate/)).toBeNull();

    await userEvent.click(canvas.getByRole("button", { name: "More" }));

    await expect(canvas.getByText(/Most of what saturates/)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "More" })).toBeNull();
  },
};

/** Someone else runs the replicas of a third-party API, so its defaults are not per replica. */
export const ThirdPartyApi: Story = {
  args: { componentId: "external-api", place: "header" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByRole("heading", { name: "Defaults" })).toBeVisible();
    await expect(canvas.queryByText("per replica")).toBeNull();
  },
};
