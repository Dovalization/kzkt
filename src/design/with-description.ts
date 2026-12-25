import { applyCommand } from "kzkt/design/commands";

import type { Design } from "kzkt/design/design";

/** A new design with what a person wrote about it, and no key for a blank text. */
export const withDescription = (design: Design, description = ""): Design =>
  applyCommand(design, { op: "setDescription", description }).design;
