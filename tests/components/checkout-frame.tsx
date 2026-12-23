import { useEffect } from "react";

import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";

import { buildEdgeSelection, buildNodeSelection } from "@/board/store";
import { BottomPanel, BottomPanelProvider } from "@/components/canvas/bottom-panel";
import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { ComponentPalette } from "@/components/canvas/component-palette";
import { parseDesignFile } from "@/components/canvas/design-file";
import { useDesignStore } from "@/components/canvas/design-provider";
import { Inspector } from "@/components/canvas/inspector";
import { useInteractionStore } from "@/components/canvas/interaction-provider";
import { StatusBar } from "@/components/canvas/status-bar";
import { TrafficBar } from "@/components/canvas/traffic-bar";
import { TrafficStrip } from "@/components/canvas/traffic-strip";

import type { CanvasScene } from "@/app/scenes";

const CHECKOUT_FILE = "docs/evidence/testbeds/product-audit/checkout-sync.design.yaml";

/**
 * The synchronous checkout of the product audit: 1,000 rps, 30% checkout writes and 70% order status
 * reads, and every request passes through the checkout API, which is the first node to give way.
 */
const buildCheckoutScene = (): CanvasScene => {
  const parsed = parseDesignFile(readFileSync(CHECKOUT_FILE, "utf8"));
  if (!parsed?.workload)
    throw new Error("the checkout of the audit should parse, with its workload");
  const { design, workload } = parsed;
  return { name: "design", design: { id: "checkout", design, workload } };
};

type DesignStore = ReturnType<typeof useDesignStore>;
type InteractionStore = ReturnType<typeof useInteractionStore>;

interface Stores {
  design: DesignStore;
  interaction: InteractionStore;
}

function StoreTap({ onStores }: { onStores: (stores: Stores) => void }) {
  const design = useDesignStore();
  const interaction = useInteractionStore();
  useEffect(() => {
    onStores({ design, interaction });
  }, [design, interaction, onStores]);
  return null;
}

/**
 * The frame of the canvas over one design: the header, the traffic strip, the inspector, the panel
 * at the bottom and the status bar, on the real stores and the real solver. The board is not here,
 * because it needs a browser that can draw.
 */
export const openFrame = (scene: CanvasScene = buildCheckoutScene()) => {
  const held: { stores?: Stores } = {};
  render(
    <CanvasProviders scene={scene}>
      <StoreTap
        onStores={(stores) => {
          held.stores = stores;
        }}
      />
      <BottomPanelProvider>
        <TrafficBar />
        <TrafficStrip />
        <Inspector />
        <BottomPanel />
        <StatusBar />
        <ComponentPalette onPlace={() => undefined} />
      </BottomPanelProvider>
    </CanvasProviders>,
  );
  const { stores } = held;
  if (!stores) throw new Error("the frame should give its stores");
  const user = userEvent.setup();
  const readDesign = () => stores.design.getState().design;
  const readWorkload = () => stores.design.getState().workload;

  const findNode = (label: string) => {
    const node = readDesign().nodes.find((each) => each.label === label);
    if (!node) throw new Error(`the design should hold ${label}`);
    return node;
  };

  return {
    user,
    design: stores.design,
    interaction: stores.interaction,
    readDesign,
    readWorkload,
    findNode,
    selectNode: (label: string) => {
      const { id } = findNode(label);
      act(() => {
        stores.interaction.getState().setSelection(buildNodeSelection([id]));
      });
    },
    selectEdge: (edgeId: string) => {
      act(() => {
        stores.interaction.getState().setSelection(buildEdgeSelection(edgeId));
      });
    },
    openTraffic: async () => {
      await user.click(screen.getByRole("button", { name: /^Traffic, / }));
      return screen.findByRole("region", { name: "Traffic" });
    },
  };
};
