import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { buildStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/designs/local/public/checkout",
  useSearchParams: () => new URLSearchParams(),
}));

import { openFrame } from "./checkout-frame";

/**
 * Stories of `docs/reference/JOURNEYS.md` that need the whole frame and no page: an edit in one place,
 * and the answer in another, on the synchronous checkout of the product audit.
 */

const type = (field: HTMLElement, value: string) => {
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
};

const readHeaderP99 = (): string => {
  const [, p99] =
    /p99\s*(\S+)/.exec(document.querySelector("header.traffic-bar")?.textContent ?? "") ?? [];
  if (p99 === undefined) throw new Error("the header should show a p99");
  return p99;
};

const rowFigure = (row: RegExp): number => {
  const [, figure] = row.exec(document.body.textContent ?? "") ?? [];
  if (figure === undefined) throw new Error(`the inspector should show ${row.source}`);
  return Number.parseFloat(figure);
};

const COST = /Cost\D*?([\d.]+)\s*units?/;
const USAGE = /(?:Healthy|Pool exhausted|Saturated|Shedding)\s*([\d.]+)%/;

describe("an edit of a node, and the figures that follow", () => {
  it("D3.5: more replicas raise the cost and lower the utilisation in the same step", () => {
    const frame = openFrame();
    frame.selectNode("Payments");
    const [costBefore, usageBefore] = [rowFigure(COST), rowFigure(USAGE)];

    const { id, replicas } = frame.findNode("Payments");
    act(() => {
      frame.design
        .getState()
        .dispatch({ op: "setReplicas", nodeId: id, replicas: replicas + 2 }, "scale");
    });

    expect(rowFigure(COST)).toBeGreaterThan(costBefore);
    expect(rowFigure(USAGE)).toBeLessThan(usageBefore);
  });

  it("O8.3: a slow provider raises the p99 of the header, and its old figures bring it back", () => {
    const frame = openFrame();
    const p99Before = readHeaderP99();
    frame.selectNode("Payment provider");
    const setServiceTimes = (p50Ms: string, p99Ms: string) => {
      type(screen.getByRole("spinbutton", { name: "Service time, p50" }), p50Ms);
      type(screen.getByRole("spinbutton", { name: "Service time, p99" }), p99Ms);
    };

    setServiceTimes("3000", "6000");
    expect(readHeaderP99()).toMatch(/\ds$/);

    setServiceTimes("300", "1200");
    expect(readHeaderP99()).toBe(p99Before);
  });
});

describe("the traffic strip, over the header and the inspector", () => {
  it("D3.1: the headroom is the first pin, at a position the slider can take", async () => {
    const frame = openFrame();
    const strip = within(await frame.openTraffic());
    const [firstPin] = await strip.findAllByRole("button", { name: /^[\d.]+×, where / });
    const firstBreak = Number.parseFloat(firstPin?.getAttribute("aria-label") ?? "");
    await frame.user.click(strip.getByRole("button", { name: "Details" }));
    const details = await screen.findByRole("dialog", { name: "Traffic details" });
    const [, headroom = ""] = /Headroom ([\d.]+)×/.exec(details.textContent ?? "") ?? [];

    expect(Number.parseFloat(headroom)).toBe(firstBreak);
    expect(firstBreak % 0.25).toBe(0);
  });

  it("O3.2: names the first node to saturate, and the formula splits its load by request class", async () => {
    const frame = openFrame();
    const strip = within(await frame.openTraffic());
    await frame.user.click(strip.getByRole("button", { name: "Details" }));
    const details = await screen.findByRole("dialog", { name: "Traffic details" });
    expect(details).toHaveTextContent("Headroom 2.5×");
    expect(details).toHaveTextContent(/Checkout API.*exhausts its thread pool/);
    await frame.user.keyboard("{Escape}");

    act(() => {
      frame.interaction.getState().setTrafficFactor(2.5);
    });
    frame.selectNode("Checkout API");
    await frame.user.click(screen.getByRole("button", { name: "Formula for utilisation" }));
    const formula = await screen.findByRole("dialog", { name: "Formula" });
    const origin = within(formula).getByText("Where it came from").parentElement;

    // 2.5k rps at 2.5×, split 70% and 30% between the two request classes.
    expect(origin).toHaveTextContent("Order status 1.8k rps");
    expect(origin).toHaveTextContent("Checkout 750 rps");
  });

  const openRequestClasses = async () => {
    const frame = openFrame();
    const strip = within(await frame.openTraffic());
    await frame.user.click(strip.getByRole("button", { name: /% reads/ }));
    const dialog = await screen.findByRole("dialog", { name: "Request classes" });
    await frame.user.click(screen.getByRole("button", { name: "Customise request classes" }));
    return { frame, dialog };
  };

  it("D2.2: two presses of Enter keep a request class, and undo brings a removed one back", async () => {
    const { frame } = await openRequestClasses();
    const countClasses = () => frame.readWorkload().requestClasses.length;
    const remove = screen.getByRole("button", { name: "Remove Order status" });

    act(() => {
      remove.focus();
    });
    await frame.user.keyboard("{Enter}");
    const question = await screen.findByRole("dialog", { name: "Remove this request class?" });
    await waitFor(() => {
      expect(within(question).getByRole("button", { name: "Cancel" })).toHaveFocus();
    });
    await frame.user.keyboard("{Enter}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Remove this request class?" })).toBeNull();
    });
    expect(countClasses()).toBe(2);

    const edgesBefore = frame.readDesign().edges;
    await frame.user.click(screen.getByRole("button", { name: "Remove Order status" }));
    const again = await screen.findByRole("dialog", { name: "Remove this request class?" });
    expect(again).toHaveTextContent("Undo brings it back.");
    await frame.user.click(within(again).getByRole("button", { name: "Remove request class" }));
    expect(countClasses()).toBe(1);

    act(() => {
      frame.design.getState().undo();
    });
    expect(countClasses()).toBe(2);
    expect(frame.readDesign().edges).toEqual(edgesBefore);
  });

  it("D2.3: a fixed rate does not grow with the traffic, and the header shows it apart", async () => {
    const { frame, dialog } = await openRequestClasses();
    await frame.user.click(screen.getByRole("button", { name: "Add a request class" }));
    const bases = within(dialog)
      .getAllByRole("combobox")
      .filter((each) => each.textContent?.includes("Share of rps"));
    await frame.user.click(bases.at(-1) ?? dialog);
    await frame.user.click(await screen.findByRole("option", { name: "Fixed rate" }));
    type(within(dialog).getAllByRole("spinbutton").at(-1) ?? dialog, "500");
    const readEntry = (label: string) =>
      document.querySelector(`header.traffic-bar [title="${label}"]`)?.textContent ?? "";
    const [fixedBefore, growingBefore] = [
      readEntry("New request class"),
      readEntry("Order status"),
    ];

    expect(fixedBefore).toContain("fixed");
    expect(growingBefore).not.toContain("fixed");
    fireEvent.change(screen.getByRole("slider", { name: "Traffic multiplier" }), {
      target: { value: "4" },
    });

    expect(readEntry("Order status")).not.toBe(growingBefore);
    expect(readEntry("New request class")).toBe(fixedBefore);
  });
});

describe("the timeout and the retries of an edge", () => {
  const readRetry = (frame: ReturnType<typeof openFrame>) =>
    frame.readDesign().edges.find((each) => each.id === "checkout-payments")?.retry;

  it("D1.4: are in the inspector as soon as it opens, and a typed count is kept", () => {
    const frame = openFrame();
    frame.selectEdge("checkout-payments");

    expect(screen.getByRole("spinbutton", { name: /^Timeout/ })).toBeInTheDocument();
    type(screen.getByRole("spinbutton", { name: /^Attempts/ }), "3");

    expect(readRetry(frame)).toEqual({ attempts: 3 });
  });

  it("hold a huge count of attempts to the bound, and still solve", () => {
    const frame = openFrame();
    frame.selectEdge("checkout-payments");

    type(screen.getByRole("spinbutton", { name: /^Attempts/ }), "1e18");

    expect(readRetry(frame)).toEqual({ attempts: 50 });
    expect(readHeaderP99()).toMatch(/\d/);
  });
});

describe("one finding about two calls", () => {
  it("D5.2: is one row, and the tab and the status bar count it once", async () => {
    const starter = buildScenarioRegistry().get("checkout.fan-out");
    if (!starter) throw new Error("the corpus should have checkout.fan-out");
    openFrame({
      name: "design",
      design: { id: "starter", design: buildStarterDesign(starter), workload: starter.workload },
    });

    expect(await screen.findAllByText("Retries with no timeout")).toHaveLength(1);
    expect(screen.getByRole("tab", { name: /Issues/ })).toHaveTextContent(/Issues\s*1$/i);
    expect(
      screen.getByRole("button", { name: "1 errors, 0 warnings — open Issues" }),
    ).toBeInTheDocument();
  });
});
