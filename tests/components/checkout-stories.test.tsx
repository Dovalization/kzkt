import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { buildStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/designs/local/public/checkout",
  useSearchParams: () => new URLSearchParams(),
}));

import { openFrame } from "./checkout-frame";
import { setFocusShown } from "./focus-shown";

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
    /p99\s*(≈?[\d.]+m?s)/.exec(document.querySelector("header.traffic-bar")?.textContent ?? "") ??
    [];
  if (p99 === undefined) throw new Error("the header should show a p99");
  return p99;
};

const rowFigure = (row: RegExp): number => {
  const [, figure] = row.exec(document.body.textContent ?? "") ?? [];
  if (figure === undefined) throw new Error(`the inspector should show ${row.source}`);
  return Number.parseFloat(figure);
};

const COST = /Cost\D*?([\d.]+)\s*units?/;
const USAGE = /(?:Healthy|Thread pool full|Saturated|Shedding)\s*([\d.]+)%/;

// cmdk scrolls the highlighted row into view, and jsdom has no scrolling.
beforeAll(() => {
  Element.prototype.scrollIntoView = () => undefined;
});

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

describe("the calculation behind a figure", () => {
  it("D3.4: gives the formula in words, and under it the same with its numbers and its result", async () => {
    const frame = openFrame();
    frame.selectNode("Payments");
    await frame.user.click(screen.getByRole("button", { name: "Formula for utilisation" }));
    const formula = await screen.findByRole("dialog", { name: "Formula" });
    const [inWords, inNumbers] = formula.querySelectorAll("[data-slot=formula-block] p");

    expect(inWords).toHaveTextContent(/[a-z]/);
    expect(inNumbers).toHaveTextContent(/\d.* = [\d.]+%$/);
  });
});

describe("a dependency that the team does not run", () => {
  it("D1.6: takes a rate limit, and its status says that it refuses above it", async () => {
    const frame = openFrame();
    frame.selectNode("Payment provider");
    await frame.user.click(screen.getByRole("button", { name: "More actions" }));
    await frame.user.click(await screen.findByRole("menuitem", { name: "Change component…" }));
    await frame.user.click(await screen.findByRole("option", { name: "Third-party API" }));
    expect(screen.queryByRole("switch", { name: "Autoscales" })).toBeNull();

    type(await screen.findByRole("spinbutton", { name: "Rate limit" }), "1");

    expect(frame.findNode("Payment provider").rateLimitRps).toBe(1);
    await frame.user.click(
      screen.getByRole("button", { name: /^Rate limited, about [\d.]+% refused$/ }),
    );
    expect(await screen.findByRole("dialog", { name: "Status" })).toHaveTextContent(
      "Refuses above its rate limit of 1 rps.",
    );
  });
});

describe("the headroom of a node in the inspector", () => {
  it("O3.4: is there with no click, and again after an edit", async () => {
    const frame = openFrame();
    frame.selectNode("Checkout API");
    const readHeadroom = () => screen.findByRole("button", { name: /^If traffic grows: / });
    expect(await readHeadroom()).toHaveTextContent("2.5×");

    const { id } = frame.findNode("Checkout API");
    act(() => {
      frame.design
        .getState()
        .dispatch({ op: "setReplicas", nodeId: id, replicas: 12 }, "spread wide");
    });

    expect(await readHeadroom()).toHaveAccessibleName("If traffic grows: no limit up to 16×");
    expect(await readHeadroom()).not.toHaveTextContent("2.5×");
  });
});

describe("the traffic strip, over the header and the inspector", () => {
  it("D2.1: takes the peak rate and the share of writes, and the header follows", async () => {
    const frame = openFrame();
    const p99Before = readHeaderP99();
    const strip = within(await frame.openTraffic());

    type(strip.getByRole("spinbutton", { name: "Base rate" }), "10000");
    await frame.user.click(strip.getByRole("button", { name: /% reads/ }));
    const dialog = await screen.findByRole("dialog", { name: "Requests" });
    fireEvent.change(within(dialog).getByRole("slider", { name: /Reads \/ writes/ }), {
      target: { value: "98" },
    });

    const { rps, requestClasses } = frame.readWorkload();
    const shareOf = (kind: "read" | "write") =>
      requestClasses
        .filter((each) => (each.kind ?? "read") === kind)
        .map((each) => ("share" in each.traffic ? each.traffic.share : 0));
    expect(rps).toBe(10_000);
    expect(shareOf("write")).toEqual([expect.closeTo(0.02)]);
    expect(shareOf("read")).toEqual([expect.closeTo(0.98)]);
    expect(readHeaderP99()).not.toBe(p99Before);
  });

  it("D3.1: names each node that gives way, and the multiple of the traffic", async () => {
    const frame = openFrame();
    const strip = within(await frame.openTraffic());
    await frame.user.click(strip.getByRole("button", { name: "Details" }));
    const details = await screen.findByRole("dialog", { name: "Traffic details" });
    // The nodes that never give way are one line until it is opened.
    await frame.user.click(within(details).getByRole("button", { name: /no limit up to/ }));

    for (const label of ["Checkout API", "Payments", "Orders"]) {
      expect(within(details).getAllByText(label)[0]).toBeVisible();
    }
    const [firstPin] = strip.getAllByRole("button", { name: /^[\d.]+×, where / });
    expect(firstPin).toHaveAccessibleName("2.5×, where Checkout API fills its thread pool");
  });

  it("D3.1: the headroom is the first pin, at a position the slider can take", async () => {
    const frame = openFrame();
    const strip = within(await frame.openTraffic());
    const [firstPin] = await strip.findAllByRole("button", { name: /^[\d.]+×, where / });
    const firstBreak = Number.parseFloat(firstPin?.getAttribute("aria-label") ?? "");
    await frame.user.click(strip.getByRole("button", { name: "Details" }));
    const details = await screen.findByRole("dialog", { name: "Traffic details" });
    const [, headroom = ""] = /If traffic grows: ([\d.]+)×/.exec(details.textContent ?? "") ?? [];

    expect(Number.parseFloat(headroom)).toBe(firstBreak);
    expect(firstBreak % 0.25).toBe(0);
  });

  it("O3.2: names the first node to saturate, and the formula splits its load by request class", async () => {
    const frame = openFrame();
    const strip = within(await frame.openTraffic());
    await frame.user.click(strip.getByRole("button", { name: "Details" }));
    const details = await screen.findByRole("dialog", { name: "Traffic details" });
    expect(details).toHaveTextContent("If traffic grows: 2.5×");
    expect(details).toHaveTextContent(/Checkout API.*Thread pool full/);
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

  const addShare = async (user: ReturnType<typeof openFrame>["user"]) => {
    await user.click(screen.getByRole("button", { name: "Add a request" }));
    await user.click(await screen.findByRole("menuitem", { name: /^Share of the base rate/ }));
  };

  const openRequestClasses = async () => {
    const frame = openFrame();
    const strip = within(await frame.openTraffic());
    await frame.user.click(strip.getByRole("button", { name: /% reads/ }));
    const dialog = await screen.findByRole("dialog", { name: "Requests" });
    await frame.user.click(screen.getByRole("button", { name: "Split further" }));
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
    const question = await screen.findByRole("dialog", { name: "Remove this request?" });
    await waitFor(() => {
      expect(within(question).getByRole("button", { name: "Cancel" })).toHaveFocus();
    });
    await frame.user.keyboard("{Enter}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Remove this request?" })).toBeNull();
    });
    expect(countClasses()).toBe(2);

    const edgesBefore = frame.readDesign().edges;
    await frame.user.click(screen.getByRole("button", { name: "Remove Order status" }));
    const again = await screen.findByRole("dialog", { name: "Remove this request?" });
    expect(again).toHaveTextContent("Undo brings it back.");
    await frame.user.click(within(again).getByRole("button", { name: "Remove request" }));
    expect(countClasses()).toBe(1);

    act(() => {
      frame.design.getState().undo();
    });
    expect(countClasses()).toBe(2);
    expect(frame.readDesign().edges).toEqual(edgesBefore);
  });

  it("D2.2: a new request class takes a share of the same traffic, on the paths of the first", async () => {
    const { frame, dialog } = await openRequestClasses();
    await addShare(frame.user);

    const shares = frame
      .readWorkload()
      .requestClasses.map((each) => ("share" in each.traffic ? each.traffic.share : 0));
    expect(shares).toHaveLength(3);
    const entries = frame.readWorkload().requestClasses.map((each) => each.entryNodeId);
    expect(new Set(entries).size).toBe(1);
    expect(shares.reduce((total, share) => total + share, 0)).toBeCloseTo(1);
    expect(dialog).toHaveTextContent(
      "A new request starts with the settings of Checkout on every edge.",
    );

    // Checkout alone calls the payments service.
    frame.selectEdge("checkout-payments");
    expect(readCarried()).toEqual(["Carries Checkout", "Carries New request"]);
  });

  it("D2.3: a fixed rate does not grow with the traffic, and the header shows it apart", async () => {
    const { frame, dialog } = await openRequestClasses();
    await frame.user.click(screen.getByRole("button", { name: "Add a request" }));
    await frame.user.click(await screen.findByRole("menuitem", { name: /^Fixed rate/ }));
    type(within(dialog).getByRole("spinbutton", { name: "Rate of New request" }), "500");
    const readEntry = (label: string) =>
      document.querySelector(`header.traffic-bar [data-request="${label}"]`)?.textContent ?? "";
    const [fixedBefore, growingBefore] = [readEntry("New request"), readEntry("Order status")];

    expect(fixedBefore).toContain("fixed");
    expect(growingBefore).not.toContain("fixed");
    fireEvent.change(screen.getByRole("slider", { name: "Traffic multiplier" }), {
      target: { value: "4" },
    });

    expect(readEntry("Order status")).not.toBe(growingBefore);
    expect(readEntry("New request")).toBe(fixedBefore);
  });
});

/** The request classes that the selected edge carries, by the names of their boxes. */
const readCarried = (): (string | null)[] =>
  within(screen.getByRole("group", { name: "Requests" }))
    .getAllByRole("checkbox", { checked: true })
    .map((box) => box.getAttribute("aria-label") ?? box.textContent);

describe("a call between two nodes", () => {
  it("D2.2: carries one request class and not the other", () => {
    const frame = openFrame();
    frame.selectEdge("checkout-payments");

    expect(readCarried()).toEqual(["Carries Checkout"]);
    expect(screen.getByRole("checkbox", { name: "Carries Order status" })).not.toBeChecked();
  });

  it("D1.4: is one of three kinds, and changes in one step", async () => {
    const frame = openFrame();
    frame.selectEdge("checkout-payments");
    const readKind = () => {
      const edge = frame.readDesign().edges.find((each) => each.id === "checkout-payments");
      return { mode: edge?.mode, isAwaited: edge?.awaited === true };
    };
    const choose = async (current: string, next: string) => {
      await frame.user.click(screen.getByRole("button", { name: `Call: ${current}` }));
      const kinds = await screen.findAllByRole("menuitemradio");
      expect(kinds).toHaveLength(3);
      await frame.user.click(screen.getByRole("menuitemradio", { name: next }));
    };

    await choose("Synchronous", "Asynchronous");
    expect(readKind()).toEqual({ mode: "async", isAwaited: false });

    await choose("Asynchronous", "Awaited");
    expect(readKind()).toEqual({ mode: "async", isAwaited: true });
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

describe("a finding on the starter of a scenario", () => {
  const openStarter = () => {
    const starter = buildScenarioRegistry().get("checkout.fan-out");
    if (!starter) throw new Error("the corpus should have checkout.fan-out");
    return openFrame({
      name: "design",
      design: { id: "starter", design: buildStarterDesign(starter), workload: starter.workload },
    });
  };
  const FINDING = "Retries with no timeout";

  it("D5.2: about two calls is one row, and the tab and the status bar count it once", async () => {
    openStarter();

    expect(await screen.findAllByText(FINDING)).toHaveLength(1);
    // The other line is the calls with no timeout and no retry.
    expect(screen.getByRole("tab", { name: /Issues/ })).toHaveTextContent(/Issues\s*2$/i);
    expect(
      screen.getByRole("button", { name: "0 errors, 2 warnings — open Issues" }),
    ).toBeInTheDocument();
  });

  it("D5.2: shows what its fix changes, before and after, and changes nothing yet", async () => {
    const frame = openStarter();
    const before = frame.readDesign();
    await frame.user.click(
      await screen.findByRole("button", { name: /^Preview fix for retries with no timeout/i }),
    );
    const preview = await screen.findByRole("dialog", { name: FINDING });

    expect(preview).toHaveTextContent(/Timeout None to 97ms/);
    expect(preview).toHaveTextContent(/Timeout None to 3280ms/);
    expect(preview).toHaveTextContent(/Whole design/);
    expect(within(preview).getByText("Issue cleared")).toBeVisible();
    expect(frame.readDesign()).toBe(before);
  });
});

describe("the focus of a line of Issues that goes away", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const openIssues = async () => {
    const starter = buildScenarioRegistry().get("checkout.fan-out");
    if (!starter) throw new Error("the corpus should have checkout.fan-out");
    const frame = openFrame({
      name: "design",
      design: { id: "starter", design: buildStarterDesign(starter), workload: starter.workload },
    });
    const fix = await screen.findByRole("button", {
      name: /^Preview fix for retries with no timeout/i,
    });
    return { frame, fix };
  };
  const expectIssuesTab = () =>
    waitFor(() => {
      expect(screen.getByRole("tab", { name: /^Issues/ })).toHaveFocus();
    });

  it("goes to the tab after its fix", async () => {
    const { frame, fix } = await openIssues();
    setFocusShown(true);
    act(() => {
      fix.focus();
    });
    await frame.user.keyboard("{Enter}");
    const apply = await screen.findByRole("button", { name: /^Apply / });
    act(() => {
      apply.focus();
    });
    await frame.user.keyboard("{Enter}");
    await expectIssuesTab();
  });

  it("goes to no control after its fix with the mouse, so the keys of the board work", async () => {
    const { frame, fix } = await openIssues();
    setFocusShown(false);
    await frame.user.click(fix);
    await frame.user.click(await screen.findByRole("button", { name: /^Apply / }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(document.body).toHaveFocus();
  });

  it("goes to the tab after its edges are deleted", async () => {
    const { frame, fix } = await openIssues();
    setFocusShown(true);
    act(() => {
      fix.focus();
    });
    const { design, dispatch } = frame.design.getState();
    const commands = design.edges
      .filter((edge) => edge.retry !== undefined)
      .map((edge) => ({ op: "removeEdge", edgeId: edge.id }) as const);
    act(() => {
      dispatch({ op: "batch", label: "deleted edges", commands }, "deleted edges");
    });
    await expectIssuesTab();
  });
});

describe("the focus after an action", () => {
  it("goes to the ⋯ menu after a change of component, and not to the issue that had it before", async () => {
    const frame = openFrame();
    const elsewhere = screen.getByRole("tab", { name: /Issues/ });
    act(() => {
      elsewhere.focus();
    });
    frame.selectNode("Checkout API");
    // The board's right-click menu opens the palette this way. The board takes no focus.
    act(() => {
      frame.interaction.getState().openPaletteToChange(frame.findNode("Checkout API").id);
    });
    await frame.user.click(await screen.findByRole("option", { name: "Worker" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "More actions" })).toHaveFocus();
    });
  });

  it.each([
    ["Enter", "Checkout API v2"],
    ["Escape", "Checkout API"],
  ])("goes back to a node's name after %s in it", async (key, name) => {
    const frame = openFrame();
    frame.selectNode("Checkout API");
    await frame.user.click(screen.getByRole("button", { name: "Checkout API" }));
    const field = screen.getByRole("textbox", { name: "Name" });
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: "Checkout API v2" } });
    await frame.user.keyboard(`{${key}}`);

    await waitFor(() => {
      expect(screen.getByRole("button", { name })).toHaveFocus();
    });
  });

  it("goes back to an edge's label after Enter in it", async () => {
    const frame = openFrame();
    frame.selectEdge("checkout-payments");
    await frame.user.click(screen.getByRole("button", { name: /label/i }));
    const field = screen.getByRole("textbox", { name: "Label" });
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: "charge the card" } });
    await frame.user.keyboard("{Enter}");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "charge the card" })).toHaveFocus();
    });
  });
});
