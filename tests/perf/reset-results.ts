import { rmSync } from "node:fs";

import { ENVIRONMENT_FILE, RESULTS_FILE } from "./measure";

/** Each run reports only its own measurements. */
export default function resetResults(): void {
  rmSync(RESULTS_FILE, { force: true });
  rmSync(ENVIRONMENT_FILE, { force: true });
}
