import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { loadComponentRegistry } from "@/registry/load";
import { App } from "@/ui/App";

import "@/ui/theme.css";
import "@/ui/layout.css";

// A malformed component definition fails here, at boot, rather than lazily at
// the first solve with a NaN three layers from its cause. The map is discarded
// for now — the scene store takes ownership of it in step 2; until then the
// only thing this call is for is the throw.
loadComponentRegistry();

const container = document.getElementById("root");
if (!container) throw new Error("Missing #root element");

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
