import { components, registryVersion } from "@/components/canvas/registry";

import { buildLandingExample } from "./landing-example";
import { buildLandingStory } from "./landing-story";

/**
 * The landing page's story, off the main thread: three ladders on the example, solved in the
 * user's browser against the bundled registry. The page asks once and the answer never changes.
 */
addEventListener("message", () => {
  const { design, workload } = buildLandingExample();
  postMessage(buildLandingStory({ design, workload, registryVersion, components }));
});
