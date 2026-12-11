import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildScenarioSeedDesign } from "kzkt/design/new-design";
import { COMPONENT_REGISTRY, loadScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { ZOOM_STEP_FACTOR } from "@/board/camera";
import { attachKeyboardControls } from "@/board/interaction/keyboard-controls";
import { createInteractionStore } from "@/board/store";
import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useInteraction } from "@/components/canvas/interaction-provider";
import { TrafficBar } from "@/components/canvas/traffic-bar";
import { createDesignStore } from "@/design/store";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";

import type { CanvasScene } from "@/app/scenes";

/**
 * The board can be panned anywhere — `panCamera` clamps nothing, only zoom has
 * a range — so before this there was no way back to a design you had scrolled
 * off except a reload. Bounding the pan would be the wrong repair, since
 * panning to empty space is how a node gets placed somewhere new.
 *
 * These pin the REQUEST rather than the resulting camera: the fit is computed
 * in `board.tsx`, against a host element no jsdom test has, which is exactly
 * why `framingRequest` is a counter on the store instead of a camera write.
 */
const scene = (): CanvasScene => {
  const scenario = loadScenarioRegistry().get(FIXTURE_SCENARIO_ID);
  if (!scenario) throw new Error(`the corpus should carry \`${FIXTURE_SCENARIO_ID}\``);

  return {
    name: "design",
    design: {
      id: "design-id",
      design: { ...buildScenarioSeedDesign(scenario), scenarioId: undefined },
      workload: scenario.workload,
    },
  };
};

function FramingProbe() {
  const requests = useInteraction((state) => state.framingRequest);
  return <output>{requests}</output>;
}

const mount = () =>
  render(
    <CanvasProviders scene={scene()}>
      <FramingProbe />
      <TrafficBar />
    </CanvasProviders>,
  );

describe("getting back to the design", () => {
  it("offers a control that asks for a framing", async () => {
    const user = userEvent.setup();
    mount();

    expect(screen.getByRole("status")).toHaveTextContent("0");

    await user.click(screen.getByRole("button", { name: /frame the whole design/i }));

    expect(screen.getByRole("status")).toHaveTextContent("1");
  });

  it("asks again on a second click, so a stale camera cannot swallow it", async () => {
    const user = userEvent.setup();
    mount();

    const fit = screen.getByRole("button", { name: /frame the whole design/i });
    await user.click(fit);
    await user.click(fit);

    // The reason `framingRequest` is a counter: a flag set twice is set once,
    // and the second ask would be silently dropped.
    expect(screen.getByRole("status")).toHaveTextContent("2");
  });
});

describe("the Shift+1 shortcut", () => {
  /**
   * Tested against the real listener rather than a pure helper, unlike the rest
   * of `keyboard-controls`, because there is no decision here to extract — the
   * whole of it is which keystroke counts. A US layout delivers `"!"` when Shift
   * is held over the `1` key, so a handler matching only `"1"` would do nothing
   * on the most common keyboard in the world and fail silently.
   */
  const attach = () => {
    const interaction = createInteractionStore();
    const design = createDesignStore(
      { schema: "sdc/design@1", title: "Empty", nodes: [], edges: [] },
      { rps: 100, segments: [] },
    );
    const detach = attachKeyboardControls({ interaction, design, components: COMPONENT_REGISTRY });
    return { interaction, detach };
  };

  const press = (key: string, init: KeyboardEventInit = {}) => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...init }));
  };

  it("frames on the key a US layout actually sends", () => {
    const { interaction, detach } = attach();

    press("!", { shiftKey: true });
    expect(interaction.getState().framingRequest).toBe(1);

    detach();
  });

  it("frames on a plain shifted 1, for layouts that send one", () => {
    const { interaction, detach } = attach();

    press("1", { shiftKey: true });
    expect(interaction.getState().framingRequest).toBe(1);

    detach();
  });

  it("leaves an unshifted 1 alone", () => {
    const { interaction, detach } = attach();

    press("1");
    expect(interaction.getState().framingRequest).toBe(0);

    detach();
  });

  it("does not fire while a field has focus", () => {
    const { interaction, detach } = attach();
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();

    input.dispatchEvent(new KeyboardEvent("keydown", { key: "!", shiftKey: true, bubbles: true }));
    expect(interaction.getState().framingRequest).toBe(0);

    input.remove();
    detach();
  });
});

describe("zoom from a button or a key (A76)", () => {
  const attach = () => {
    const interaction = createInteractionStore();
    const design = createDesignStore(
      { schema: "sdc/design@1", title: "Empty", nodes: [], edges: [] },
      { rps: 100, segments: [] },
    );
    const detach = attachKeyboardControls({ interaction, design, components: COMPONENT_REGISTRY });
    return { interaction, detach };
  };

  const press = (key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
    window.dispatchEvent(event);
    return event;
  };

  it("zooms in on Ctrl and plus, and takes the key from the browser", () => {
    const { interaction, detach } = attach();

    const event = press("=", { ctrlKey: true });
    expect(interaction.getState().zoomRequest).toEqual({ factor: ZOOM_STEP_FACTOR, count: 1 });
    expect(event.defaultPrevented).toBe(true);

    detach();
  });

  it("zooms out on Cmd and minus", () => {
    const { interaction, detach } = attach();

    press("-", { metaKey: true });
    expect(interaction.getState().zoomRequest).toEqual({ factor: 1 / ZOOM_STEP_FACTOR, count: 1 });

    detach();
  });

  it("leaves a plain minus alone, and leaves the page zoom to the browser in a field", () => {
    const { interaction, detach } = attach();
    press("-");

    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "-", ctrlKey: true, bubbles: true }));

    expect(interaction.getState().zoomRequest.count).toBe(0);
    input.remove();
    detach();
  });

  it("offers a zoom button on each side, and a palette button", async () => {
    const user = userEvent.setup();
    render(
      <CanvasProviders scene={scene()}>
        <ZoomProbe />
        <TrafficBar />
      </CanvasProviders>,
    );

    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    await user.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(screen.getByLabelText("zoom")).toHaveTextContent(`${String(1 / ZOOM_STEP_FACTOR)}:2`);

    await user.click(screen.getByRole("button", { name: "Add a component" }));
    expect(screen.getByLabelText("palette")).toHaveTextContent("open");
  });
});

function ZoomProbe() {
  const zoomRequest = useInteraction((state) => state.zoomRequest);
  const isPaletteOpen = useInteraction((state) => state.isPaletteOpen);
  return (
    <>
      <output aria-label="zoom">{`${String(zoomRequest.factor)}:${String(zoomRequest.count)}`}</output>
      <output aria-label="palette">{isPaletteOpen ? "open" : "closed"}</output>
    </>
  );
}
