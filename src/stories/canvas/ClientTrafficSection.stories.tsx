import { expect, userEvent, within } from "storybook/test";

import { ClientTrafficSection } from "@/components/canvas/inspector/client-traffic-section";
import { useInteraction } from "@/components/canvas/interaction-provider";

import { canvasHarness, designScene, NODE, scenarioScene, seededDesign } from "./harness";

import type { CanvasScene } from "@/app/scenes";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Design } from "kzkt/design/design";

/**
 * What a client sends, in its inspector where the source footnote was.
 *
 * The base rate and the reads/writes split when the traffic enters only at this client. A link
 * to the traffic strip when it enters at more than one node, because one client's field would
 * then set the rate of all of them. "Sends nothing." with an action when no request class
 * enters here. The strip keeps the traffic multiplier, so every state links to it.
 */
const classes = { className: "w-(--inspector-width) border border-border bg-card" };

const meta = {
  title: "Canvas/Inspector/ClientTrafficSection",
  component: ClientTrafficSection,
  tags: ["autodocs"],
  args: { nodeId: NODE.client },
  decorators: [canvasHarness(classes)],
} satisfies Meta<typeof ClientTrafficSection>;

export default meta;

type Story = StoryObj<typeof meta>;

const PARTNER = "partner";

/** The starter with a second client, which sends nothing until a request class enters it. */
const withPartner = (): Partial<Design> => {
  const design = seededDesign();
  return {
    nodes: [...design.nodes, { id: PARTNER, componentId: "client", replicas: 1 }],
    edges: [
      ...design.edges,
      {
        id: "partner-edge",
        from: { nodeId: PARTNER },
        to: { nodeId: NODE.edge },
        mode: "sync",
        fanout: 1,
      },
    ],
  };
};

const severalClientsScene = (): CanvasScene => {
  const scene = designScene(withPartner());
  if (scene.name !== "design") throw new Error("designScene should return a design scene");
  const starterClasses = scene.design.workload?.requestClasses ?? [];
  return {
    ...scene,
    design: {
      ...scene.design,
      workload: {
        rps: 1200,
        requestClasses: [
          ...starterClasses,
          { id: "feed", label: "Partner feed", entryNodeId: PARTNER, traffic: { share: 0.2 } },
        ],
      },
    },
  };
};

/** The traffic enters only here: the base rate before the multiplier, and the split, as lines. */
export const OneClient: Story = {
  play: async ({ canvasElement }) => {
    const section = within(canvasElement);
    await expect(section.getByRole("spinbutton", { name: "Base rate" })).toHaveValue("1200");
    await expect(section.getByRole("slider", { name: /Reads \/ writes/ })).toHaveValue("35");
    await expect(
      section.getByRole("spinbutton", { name: "Base rate" }),
    ).toHaveAccessibleDescription(/before the traffic multiplier/);
  },
};

/** No request class enters here. The action sends the split that the strip shows. */
export const SendsNothing: Story = {
  args: { nodeId: PARTNER },
  decorators: [canvasHarness({ scene: designScene(withPartner()), ...classes })],
  play: async ({ canvasElement }) => {
    const section = within(canvasElement);
    await expect(section.getByText("Sends nothing.")).toBeVisible();
    await expect(section.queryByRole("spinbutton", { name: "Base rate" })).toBeNull();

    await userEvent.click(section.getByRole("button", { name: "Send requests from it" }));
    await expect(section.getByText(/enter at more than one node/)).toBeVisible();
  },
};

/** Requests enter at two clients, so one client's field would set both: the strip does it. */
export const SeveralClients: Story = {
  decorators: [canvasHarness({ scene: severalClientsScene(), ...classes })],
  play: async ({ canvasElement }) => {
    const section = within(canvasElement);
    await expect(section.getByText(/enter at more than one node/)).toBeVisible();
    await expect(section.queryByRole("spinbutton", { name: "Base rate" })).toBeNull();
    await expect(section.queryByRole("slider")).toBeNull();
  },
};

/** A scenario fixes the workload, so the controls show its figures and take no input. */
export const FixedByAScenario: Story = {
  decorators: [canvasHarness({ scene: scenarioScene(), ...classes })],
  play: async ({ canvasElement }) => {
    const section = within(canvasElement);
    await expect(section.getByText(/^Fixed by/)).toBeVisible();
    await expect(section.getByRole("spinbutton", { name: "Base rate" })).toBeDisabled();
    await expect(section.getByRole("slider", { name: /Reads \/ writes/ })).toBeDisabled();
  },
};

function StripState() {
  const isOpen = useInteraction((state) => state.isTrafficStripOpen);
  return <output aria-label="Traffic strip">{isOpen ? "open" : "closed"}</output>;
}

/** The link opens the traffic strip, which keeps the multiplier. */
export const OpensTheStrip: Story = {
  render: (args) => (
    <>
      <ClientTrafficSection {...args} />
      <StripState />
    </>
  ),
  play: async ({ canvasElement }) => {
    const section = within(canvasElement);
    await expect(section.getByRole("status", { name: "Traffic strip" })).toHaveTextContent(
      "closed",
    );
    await userEvent.click(section.getByRole("button", { name: "Open the traffic strip" }));
    await expect(section.getByRole("status", { name: "Traffic strip" })).toHaveTextContent("open");
  },
};
