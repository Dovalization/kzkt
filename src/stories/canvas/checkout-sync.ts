import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";

import checkoutSyncText from "../../../docs/evidence/testbeds/product-audit/checkout-sync.design.yaml?raw";

import type { CanvasScene } from "@/app/scenes";
import type { NodeInstance } from "kzkt/design/design";

/**
 * The checkout of the product audit, which calls a payment provider synchronously: the design that
 * the journeys of the inspector open. Each node changes by the patch that names its id.
 */
export const buildCheckoutSyncScene = (
  nodePatches: Record<string, Partial<NodeInstance>> = {},
): CanvasScene => {
  const { document } = parseDesignText(checkoutSyncText);
  const design = fromDesignDocument(document);
  const workload = toWorkload(document);
  if (workload === undefined) throw new Error("the checkout-sync design should carry a workload");
  const nodes = design.nodes.map((node) => ({ ...node, ...nodePatches[node.id] }));
  return {
    name: "design",
    design: { id: "checkout-sync", design: { ...design, nodes }, workload },
  };
};
