import type { Edge } from "kzkt/design/design";

/**
 * One end of an edge, as a patch of the edge. Written out for each end because TypeScript does not
 * check the value of a computed key: `{ [end]: { node } }` compiled, and no command took it.
 */
export const buildEdgeEndPatch = (
  end: "from" | "to",
  value: Edge["from"],
): Pick<Edge, "from"> | Pick<Edge, "to"> => (end === "from" ? { from: value } : { to: value });
