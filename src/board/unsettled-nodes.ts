import { getNodeDisplayName } from "kzkt/design/display-name";

import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Unsettled } from "kzkt/simulation/unsettled-nodes";

/** Why a figure shows "—": "No figure: load never settles at Billing and Webhooks." */
export const formatNoEndValue = (
  unsettled: ReadonlyMap<string, Unsettled>,
  design: Pick<Design, "nodes">,
  components: ReadonlyMap<string, ComponentDefinition>,
): string => {
  const names = [...unsettled]
    .filter(([, kind]) => kind === "loop")
    .map(([nodeId]) => getNodeDisplayName(nodeId, design, components));
  const leading = names.slice(0, -1);
  const last = names.at(-1) ?? "";
  const list = leading.length === 0 ? last : `${leading.join(", ")} and ${last}`;
  return `No figure: load never settles at ${list}.`;
};
