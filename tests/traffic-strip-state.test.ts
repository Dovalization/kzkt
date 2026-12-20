import { describe, expect, it } from "vitest";

import { createInteractionStore } from "@/board/store";

describe("the traffic strip's open state", () => {
  it("is closed when the board opens", () => {
    expect(createInteractionStore().getState().isTrafficStripOpen).toBe(false);
  });

  it("opens and closes without touching the palette", () => {
    const store = createInteractionStore();

    store.getState().setTrafficStripOpen(true);
    expect(store.getState().isTrafficStripOpen).toBe(true);
    expect(store.getState().isPaletteOpen).toBe(false);

    store.getState().setTrafficStripOpen(false);
    expect(store.getState().isTrafficStripOpen).toBe(false);
  });
});
