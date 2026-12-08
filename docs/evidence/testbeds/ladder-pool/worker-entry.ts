import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { summariseRung } from "kzkt/simulation/traffic-sweep";

// The app's worker, without the app: one rung in, its summary out (`solve-protocol.ts`).
addEventListener("message", (event: MessageEvent) => {
  const { id, input, from } = event.data;
  postMessage({
    id,
    summary: summariseRung(solve(input, { components: COMPONENT_REGISTRY, from })),
  });
});
