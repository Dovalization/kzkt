import { act, fireEvent, screen } from "@testing-library/react";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/designs/local/public/checkout",
  useSearchParams: () => new URLSearchParams(),
}));

import { openFrame } from "./checkout-frame";

import type { CanvasScene } from "@/app/scenes";

/**
 * The split of reads and writes changes two shares. The request classes stay, so no edge and no
 * limit that names one loses it.
 */

const openSplit = async (frame: ReturnType<typeof openFrame>) => {
  await frame.openTraffic();
  await frame.user.click(screen.getByRole("button", { name: /^\d+% reads · / }));
  return screen.findByRole("slider", { name: "Reads / writes" });
};

const dragTo = (slider: HTMLElement, ...readPercents: number[]) => {
  readPercents.forEach((percent) => {
    fireEvent.change(slider, { target: { value: String(percent) } });
  });
};

const firstPin = async () => {
  const [pin] = await screen.findAllByRole("button", { name: /^[\d.]+×, where / });
  return pin?.getAttribute("aria-label");
};

describe("the split slider of the traffic bar", () => {
  it("leaves the design, the workload and the first limit as they were, there and back", async () => {
    const frame = openFrame();
    const slider = await openSplit(frame);
    const [design, workload] = [frame.readDesign(), frame.readWorkload()];

    dragTo(slider, 71, 70);

    expect(frame.readWorkload()).toEqual(workload);
    expect(frame.readDesign()).toEqual(design);
    expect(await firstPin()).toBe("2.5×, where Checkout API exhausts its thread pool");
  });

  it("changes where the requests enter and nothing else, there and back", async () => {
    const frame = openFrame();
    await frame.openTraffic();
    const workload = frame.readWorkload();
    const enterAt = async (node: string) => {
      await frame.user.click(screen.getByRole("combobox", { name: /Entry point/ }));
      await frame.user.click(await screen.findByRole("option", { name: node }));
    };

    await enterAt("API gateway");
    expect(frame.readWorkload().requestClasses).toEqual(
      workload.requestClasses.map((requestClass) => ({
        ...requestClass,
        entryNodeId: frame.findNode("API gateway").id,
      })),
    );
    await enterAt("Shoppers");

    expect(frame.readWorkload()).toEqual(workload);
  });

  it("leaves one undo step where a drag adds the second class", async () => {
    const scene: CanvasScene = {
      name: "design",
      design: {
        id: "one-class",
        design: {
          title: "One class",
          nodes: [
            { id: "client", componentId: "client", replicas: 1 },
            { id: "api", componentId: "app-server", replicas: 1 },
          ],
          edges: [
            {
              id: "entry",
              from: { nodeId: "client" },
              to: { nodeId: "api" },
              mode: "sync",
              fanout: 1,
            },
          ],
        },
        workload: buildDefaultWorkload("client"),
      },
    };
    const frame = openFrame(scene);
    await frame.openTraffic();
    await frame.user.click(screen.getByRole("button", { name: /^\d+% reads · / }));
    const slider = await screen.findByRole("slider", { name: "Reads / writes" });
    const stepsBefore = frame.design.getState().undoable.length;

    act(() => {
      dragTo(slider, 90, 80, 70);
    });

    expect(frame.design.getState().undoable.length - stepsBefore).toBe(1);
    expect(frame.readWorkload().requestClasses.map((requestClass) => requestClass.id)).toEqual([
      "default",
      "client-write",
    ]);
  });
});
