import { useEffect } from "react";

import { CATEGORY_LABELS } from "kzkt/registry/component";
import { expect, fn, screen, waitFor, within } from "storybook/test";

import { resolvePositions } from "@/board/layout";
import { ComponentPalette } from "@/components/canvas/component-palette";
import { useDesign, useDesignStore } from "@/components/canvas/design-provider";
import { Inspector } from "@/components/canvas/inspector";
import { useInteraction, useInteractionStore } from "@/components/canvas/interaction-provider";
import { components } from "@/components/canvas/registry";

import { boardHost, canvasHarness, NODE } from "./harness";

import type { Point } from "@/board/projection";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Design } from "kzkt/design/design";

/**
 * The catalogue, over the middle of the board, on Cmd/Ctrl+Shift+P.
 *
 * The second way a component gets added — the first is dragging an out-port
 * onto empty board, which ranks by `accepts` and creates the edge in the same
 * motion. Neither replaces the other and there is no setting between them: a
 * port drag is fast and contextual, and a palette is how you BROWSE, and how
 * you put a node down before knowing what it connects to.
 *
 * Three things are worth seeing here. The list is grouped by the registry's own
 * `category`, so storage sits with storage. Choosing a row places the component
 * at the camera focus — the world point under the middle of the viewport — and
 * dismisses. And the components added most often in this browser come first,
 * under "Frequently used".
 *
 * It renders through a portal, so these stories query `screen` rather than the
 * story's own canvas — the dialog is not inside it.
 *
 * The additions are CLEARED at the start of every play function. They are real
 * and they persist, so a story that assumed no "Frequently used" would pass
 * alone and fail after one that added something.
 */
const meta = {
  title: "Canvas/ComponentPalette",
  component: ComponentPalette,
  tags: ["autodocs"],
  decorators: [boardHost(), canvasHarness({ paletteOpen: true })],
  // Only a clicked port dot calls it — every story here arms a placement instead,
  // which goes through the gesture and needs nothing passed in.
  args: { onPlace: () => undefined },
} satisfies Meta<typeof ComponentPalette>;

export default meta;

type Story = StoryObj<typeof meta>;

const FREQUENTLY_USED = "Frequently used";
const ADDITIONS_KEY = "kzkt.palette.added";

/**
 * As though this browser had added these components this often, or nothing.
 *
 * Before the palette opens, in a story's `beforeEach`, so that it opens on them as it would in use.
 * An open palette reads them again on a `storage` event, which the browser fires in OTHER tabs only,
 * so this dispatches one by hand.
 */
const storeAdditions = (additions: [componentId: string, count: number][] = []) => {
  localStorage.clear();
  if (additions.length > 0) localStorage.setItem(ADDITIONS_KEY, JSON.stringify(additions));
  window.dispatchEvent(new StorageEvent("storage", { key: ADDITIONS_KEY }));
};

const THREE_ADDED: [string, number][] = [
  ["load-balancer", 2],
  ["sql-store", 3],
  ["app-server", 5],
];

/**
 * What the board has, since the board itself is Pixi and leaves no DOM.
 *
 * A probe rather than mounting the inspector beside the palette: what the
 * `Placed` story is about is whether choosing a row reaches the document, and
 * the document is what the store holds.
 */
function BoardGesture() {
  const kind = useInteraction((state) => state.gesture.kind);
  return <p data-testid="gesture">{kind}</p>;
}

/** Opens the palette to change one node, the way "Change component…" does. */
function ChangesOrders() {
  const interaction = useInteractionStore();
  // A tick later, because the harness opens the palette in its own effect, after this one, and that
  // open clears the change.
  useEffect(() => {
    const timer = setTimeout(() => {
      interaction.getState().openPaletteToChange(NODE.orders);
    }, 0);
    return () => {
      clearTimeout(timer);
    };
  }, [interaction]);
  return <ComponentPalette onPlace={() => undefined} />;
}

function OrdersComponent() {
  const componentId = useDesign(
    (state) => state.design.nodes.find((node) => node.id === NODE.orders)?.componentId,
  );
  return <p data-testid="orders-component">{componentId}</p>;
}

function PlacedNodes() {
  const count = useDesign((state) => state.design.nodes.length);
  return <p data-testid="placed">{count} placed</p>;
}

/** Every component, under the category the registry files it in. */
export const Grouped: Story = {
  play: async () => {
    storeAdditions();

    // The field, not the × of the title bar — the palette is opened to be typed in.
    await expect(await screen.findByRole("combobox", { name: "Search components" })).toHaveFocus();

    const categories = new Set([...components.values()].map((each) => each.category));
    for (const category of categories) {
      await expect(await screen.findByText(CATEGORY_LABELS[category])).toBeVisible();
    }

    // Nothing was added, so the group above the categories is not there.
    await expect(screen.queryByText(FREQUENTLY_USED)).toBeNull();
  },
};

/**
 * The row under the cursor is drawn differently from the ones that are not.
 *
 * A COMPUTED colour rather than an attribute, and it is the only assertion here
 * that would have caught what it exists for. `cmdk` writes `data-selected` on
 * every row — `"true"` on one and `"false"` on the rest — and shadcn's shipped
 * class highlights on the bare `data-selected:` variant, which Tailwind reads
 * as "the attribute is present". So the attribute was always right and every
 * row was painted the same. The rule about a visual channel with
 * nothing able to contradict it is this, one layer down.
 */
export const HighlightsTheRowUnderTheCursor: Story = {
  play: async ({ userEvent }) => {
    storeAdditions();

    const rows = await screen.findAllByRole("option");
    const [first, second] = rows;
    if (!first || !second) throw new Error("the catalogue should list several components");

    await userEvent.hover(second);

    await waitFor(() => {
      expect(second).toHaveAttribute("data-selected", "true");
    });
    await expect(getComputedStyle(second).backgroundColor).not.toBe(
      getComputedStyle(first).backgroundColor,
    );
  },
};

/**
 * A screen reader follows `aria-activedescendant`, so it has to name the row that is highlighted.
 * `cmdk` 1.1.1 chose the highlighted row after a search before it marked the row, so the
 * attribute named the row that WAS highlighted, and after a search that moved the highlight to
 * another group it named a row that no longer exists.
 */
export const ActiveDescendantNamesTheHighlightedRow: Story = {
  play: async ({ userEvent }) => {
    storeAdditions();
    const search = await screen.findByRole("combobox", { name: "Search components" });
    const highlightedId = (): string | undefined =>
      document.querySelector('[cmdk-item][data-selected="true"]')?.id;

    await waitFor(() => {
      expect(search.getAttribute("aria-activedescendant")).toBe(highlightedId());
    });

    await userEvent.type(search, "edge");
    await expect(screen.getByRole("option", { name: "API gateway" })).toBeVisible();
    await waitFor(() => {
      expect(search.getAttribute("aria-activedescendant")).toBe(highlightedId());
    });

    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => {
      expect(search.getAttribute("aria-activedescendant")).toBe(highlightedId());
    });

    await userEvent.clear(search);
    await userEvent.type(search, "zzzz");
    await screen.findByRole("option", { name: "No component matches." });
    await expect(document.querySelector("[cmdk-item]")).toBeNull();
    await waitFor(() => {
      expect(search.getAttribute("aria-activedescendant")).toBeNull();
    });

    await userEvent.clear(search);
    await waitFor(() => {
      expect(highlightedId()).toBeDefined();
      expect(search.getAttribute("aria-activedescendant")).toBe(highlightedId());
    });
  },
};

/** Typing narrows it, on the name and on the category together. */
export const Searched: Story = {
  play: async ({ userEvent }) => {
    storeAdditions();

    await userEvent.type(
      await screen.findByRole("combobox", { name: "Search components" }),
      "queue",
    );
    await expect(screen.getByRole("option", { name: "Message queue" })).toBeVisible();
    await expect(screen.queryByRole("option", { name: "App server" })).toBeNull();
  },
};

/** "Async" was the label of the group that is now Messaging, and still finds it. */
export const SearchedByAnOldCategoryWordAsync: Story = {
  play: async ({ userEvent }) => {
    storeAdditions();

    await userEvent.type(
      await screen.findByRole("combobox", { name: "Search components" }),
      "async",
    );
    await expect(screen.getByRole("option", { name: "Message queue" })).toBeVisible();
    await expect(screen.queryByRole("option", { name: "App server" })).toBeNull();
  },
};

/** A product finds the component that stands for it, and the row names the product (A41). */
export const SearchedByProduct: Story = {
  play: async ({ userEvent }) => {
    storeAdditions();

    await userEvent.type(
      await screen.findByRole("combobox", { name: "Search components" }),
      "Postgres",
    );
    const sqlStore = screen.getByRole("option", { name: "SQL store" });
    await expect(sqlStore).toBeVisible();
    await expect(sqlStore).toHaveTextContent("SQL store · PostgreSQL");
    await expect(screen.queryByRole("option", { name: "App server" })).toBeNull();
  },
};

/** A product equal to the search lists before a product that only holds it as a word. */
export const SearchedByAnEqualProduct: Story = {
  play: async ({ userEvent }) => {
    storeAdditions();

    await userEvent.type(
      await screen.findByRole("combobox", { name: "Search components" }),
      "kafka",
    );
    const options = await screen.findAllByRole("option");
    const names = options.map((option) => option.getAttribute("aria-label") ?? option.textContent);
    const eventStream = names.findIndex((name) => name?.startsWith("Event stream"));
    const worker = names.findIndex((name) => name?.startsWith("Worker"));
    await expect(eventStream).toBe(0);
    await expect(worker).toBeGreaterThan(eventStream);
  },
};

/**
 * Enter ARMS placement. Nothing is written to the document yet.
 *
 * The node lands where you put it — the palette closes, the component rides the
 * cursor, and a click on the board commits it. That is the rule the board did
 * not have: a port drag creates its node the instant you let go, wherever you
 * let go, and this one creates nothing until you say so.
 */
export const Armed: Story = {
  render: () => (
    <>
      <ComponentPalette onPlace={() => undefined} />
      <PlacedNodes />
      <Inspector />
    </>
  ),
  play: async ({ canvas, userEvent }) => {
    storeAdditions();

    const placed = canvas.getByTestId("placed");
    // Read rather than written down: the seeded starter has nine nodes today
    // and a story asserting that number would fail the day it gains a tenth.
    const before = placed.textContent;

    await userEvent.type(
      await screen.findByRole("combobox", { name: "Search components" }),
      "queue",
    );
    await userEvent.keyboard("{Enter}");

    // The palette is out of the way, and the document is untouched.
    await waitFor(() => {
      expect(screen.queryByRole("combobox")).toBeNull();
    });
    await expect(placed).toHaveTextContent(before ?? "");

    // And the inspector holds on the component being held, so the panel does
    // not blink out between choosing a thing and putting it down.
    await expect(screen.getByText(/Work waits here for one consumer/)).toBeVisible();
  },
};

/**
 * The three components added most often in this browser come first, and stay in their own
 * categories too. The first of them is highlighted, so Return adds it. The count counts
 * components, not rows.
 */
export const FrequentlyUsed: Story = {
  beforeEach: () => {
    storeAdditions(THREE_ADDED);
  },
  play: async () => {
    await expect(await screen.findByText(FREQUENTLY_USED)).toBeVisible();
    const [first, second, third] = screen.getAllByRole("option");
    await expect(first).toHaveAccessibleName("App server");
    await expect(second).toHaveAccessibleName("SQL store");
    await expect(third).toHaveAccessibleName("Load balancer");
    await waitFor(() => expect(first).toHaveAttribute("aria-selected", "true"));
    await expect(screen.getAllByRole("option", { name: "SQL store" })).toHaveLength(2);
    await expect(screen.getByText("20 of 20 components")).toBeInTheDocument();
  },
};

/**
 * With fewer than three different components added, there is no group and no space for one: the
 * first category starts right below the field.
 */
export const FewerThanThreeAddedHasNoGroup: Story = {
  beforeEach: () => {
    storeAdditions([
      ["sql-store", 3],
      ["app-server", 5],
    ]);
  },
  play: async () => {
    const field = await screen.findByRole("combobox", { name: "Search components" });
    await expect(screen.queryByText(FREQUENTLY_USED)).toBeNull();
    const [firstRow] = screen.getAllByRole("option");
    await expect(firstRow).toHaveAccessibleName("Client");

    const heading = screen.getByText(CATEGORY_LABELS.external);
    const gapPx = heading.getBoundingClientRect().top - field.getBoundingClientRect().bottom;
    await expect(gapPx).toBeLessThan(24);
  },
};

/**
 * An abbreviation finds its component, and the row says which product it stands for. The count
 * says how many of the components the list shows, and the × in the field clears the search.
 */
export const SearchedByAnAbbreviation: Story = {
  play: async ({ userEvent }) => {
    storeAdditions(THREE_ADDED);
    const field = await screen.findByRole("combobox", { name: "Search components" });

    await userEvent.type(field, "pg");

    const [onlyRow, ...others] = screen.getAllByRole("option");
    await expect(others).toHaveLength(0);
    await expect(onlyRow).toHaveTextContent("SQL store · PostgreSQL");
    await expect(screen.queryByText(FREQUENTLY_USED)).toBeNull();
    await expect(screen.getByText("1 of 20 components")).toBeInTheDocument();
    await expect(screen.getByRole("button", { name: "Clear search" })).toBeVisible();
  },
};

/** The × shows our tooltip, clears the search, and leaves the focus in the field. */
export const ClearSearch: Story = {
  play: async ({ step, userEvent }) => {
    storeAdditions();
    const field = await screen.findByRole("combobox", { name: "Search components" });
    await userEvent.type(field, "redis");

    await step("the tooltip names the ×", async () => {
      await userEvent.hover(screen.getByRole("button", { name: "Clear search" }));
      await waitFor(() =>
        expect(document.querySelector('[data-slot="tooltip-content"]')).toHaveTextContent(
          "Clear search",
        ),
      );
    });

    await step("a click clears, and typing goes on in the field", async () => {
      await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
      await expect(field).toHaveValue("");
      await expect(field).toHaveFocus();
      await expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
    });
  },
};

/** Escape clears a search first, and closes the palette at the second press. */
export const EscapeClearsThenCloses: Story = {
  play: async ({ userEvent }) => {
    storeAdditions();
    const field = await screen.findByRole("combobox", { name: "Search components" });
    await userEvent.type(field, "kafka");

    await userEvent.keyboard("{Escape}");
    await expect(field).toHaveValue("");
    await expect(field).toBeVisible();

    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("combobox", { name: "Search components" })).toBeNull(),
    );
  },
};

/**
 * The highlighted component's own words, in the inspector.
 *
 * `summary`, `caveats` and a cited `baseline` are in the registry for all
 * nineteen components and were readable in no surface at all before this.
 *
 * **The palette does not show them, and four attempts is why.** A strip at the
 * foot took height from the rows the palette exists to show; a ⌥⏎ to expand it
 * made a user ask for something they wanted by default; a column inside the
 * dialog cost 44rem; and a card floating beside it read as a surface with no
 * home. The panel that already describes things had the room all along, so the
 * palette only says which component it is pointing at.
 */
export const PreviewsInTheInspector: Story = {
  render: () => (
    <>
      <ComponentPalette onPlace={() => undefined} />
      <Inspector />
    </>
  ),
  play: async ({ userEvent }) => {
    storeAdditions();

    await userEvent.type(
      await screen.findByRole("combobox", { name: "Search components" }),
      "queue",
    );

    await expect(await screen.findByText(/Work waits here for one consumer/)).toBeVisible();
    await expect(screen.getByText(/Does not make the consumer faster/)).toBeVisible();
    await expect(screen.getByText(/Does not bound that delay/)).toBeVisible();
    const p99 = screen.getByText("p99").closest("div");
    await expect(p99).toHaveTextContent(/^p9915ms$/);
  },
};

/**
 * It follows the highlight, so walking the list reads the catalogue — and it
 * hands the panel back when the palette closes.
 */
export const PreviewFollowsTheHighlight: Story = {
  render: () => (
    <>
      <ComponentPalette onPlace={() => undefined} />
      <Inspector />
    </>
  ),
  play: async ({ userEvent }) => {
    storeAdditions();

    await userEvent.hover(await screen.findByRole("option", { name: "Cache" }));
    await expect(await screen.findByText(/A read cache in front of a datastore/)).toBeVisible();

    await userEvent.hover(screen.getByRole("option", { name: "SQL store" }));
    await expect(
      await screen.findByText(/Does not serve more writes when you add replicas/),
    ).toBeVisible();

    // Closing hands the panel back rather than leaving it describing a
    // component nobody chose.
    await userEvent.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByText(/Does not serve more writes/)).toBeNull();
    });
  },
};

/**
 * Every way of closing the palette abandons the edge that opened it.
 *
 * The dangling line survives while the palette asks what it should reach, and a
 * dismissal is a question nobody answered. `placement-gesture.test.ts` covers
 * the store rule; this covers the WIRING, which is the half a unit test cannot
 * see — the palette closes three ways and only two of them reach the dialog's
 * `onOpenChange`.
 */
export const OutsideClickAbandonsTheEdge: Story = {
  decorators: [
    boardHost(),
    canvasHarness({
      paletteOpen: true,
      connectingFrom: { node: NODE.orders, port: "calls", side: "right" },
    }),
  ],
  render: () => (
    <>
      <ComponentPalette onPlace={() => undefined} />
      <BoardGesture />
    </>
  ),
  play: async ({ canvas, userEvent }) => {
    storeAdditions();

    await expect(canvas.getByTestId("gesture")).toHaveTextContent("newEdge");

    // The backdrop, which is what a click outside the dialog lands on.
    const backdrop = document.querySelector("[data-slot=dialog-overlay]");
    if (!(backdrop instanceof HTMLElement)) throw new Error("the dialog should have a backdrop");
    await userEvent.click(backdrop);

    await waitFor(() => {
      expect(screen.queryByRole("combobox")).toBeNull();
    });
    await expect(canvas.getByTestId("gesture")).toHaveTextContent("idle");
  },
};

/**
 * Armed from a port, the list answers a narrower question.
 *
 * `accepts` RANKS and never forbids, so everything stays listed and stays
 * selectable — what the second group does is say out loud that a component is
 * unusual here, not unavailable. A user who picks one gets a rule finding
 * rather than a refusal, which is invariant 7 showing through to the copy.
 *
 * The headings say WHICH and the field says what FOR. They named the source
 * component once — "Usually after App Server" — and the pair was long twice
 * over and unbalanced against its other half.
 */
export const ArmedFromAPort: Story = {
  decorators: [
    boardHost(),
    canvasHarness({
      paletteOpen: true,
      connectingFrom: { node: NODE.orders, port: "calls", side: "right" },
    }),
  ],
  play: async () => {
    storeAdditions();

    const field = await screen.findByRole("combobox", { name: "Search components" });
    await expect(field).toHaveAttribute("placeholder", expect.stringContaining("Search to follow"));

    const headings = [...document.querySelectorAll("[cmdk-group-heading]")].map(
      (heading) => heading.textContent,
    );
    await expect(headings).toEqual(["Suggested", "Everything else"]);

    // Both groups hold rows, and both are selectable. `accepts` orders the
    // list; it does not shorten it.
    for (const heading of headings) {
      const group = screen.getByText(heading ?? "").closest("[cmdk-group]");
      if (!(group instanceof HTMLElement)) throw new Error("a heading should sit in its group");
      await expect(within(group).getAllByRole("option").length).toBeGreaterThan(0);
    }
  },
};

/** Far from every card of the starter, so a card fits there. */
const CLEAR_POINT = { x: 4800, y: 4800 };
const atClearPoint = (): Point => CLEAR_POINT;
const atOrders = (design: Design): Point =>
  resolvePositions(design).get(NODE.orders) ?? CLEAR_POINT;

/** Opens the palette for a board point, as a pull end, a double-click or "Add a component" does. */
function OpenPaletteAt({ at }: { at: (design: Design) => Point }) {
  const interaction = useInteractionStore();
  const designStore = useDesignStore();
  useEffect(() => {
    interaction.getState().setPaletteOpen(true, at(designStore.getState().design));
  }, [interaction, designStore, at]);
  return null;
}

const formatPoint = (point: Point): string => `${String(point.x)},${String(point.y)}`;

function OrdersAt() {
  const ordersAt = useDesign((state) => formatPoint(atOrders(state.design)));
  return <p data-testid="orders-at">{ordersAt}</p>;
}

function HeldAt() {
  const gesture = useInteraction((state) => state.gesture);
  const heldAt = gesture.kind === "placement" ? formatPoint(gesture.at) : "";
  return <p data-testid="held-at">{heldAt}</p>;
}

/** A point with room: the chosen card lands there, with no card in hand (ADR-044). */
export const LandsWherePointed: Story = {
  decorators: [boardHost(), canvasHarness()],
  args: { onPlace: fn() },
  render: (args) => (
    <>
      <OpenPaletteAt at={atClearPoint} />
      <ComponentPalette onPlace={args.onPlace} />
      <BoardGesture />
    </>
  ),
  play: async ({ args, canvas, userEvent }) => {
    storeAdditions();

    await userEvent.type(
      await screen.findByRole("combobox", { name: "Search components" }),
      "queue",
    );
    await userEvent.keyboard("{Enter}");

    await expect(args.onPlace).toHaveBeenCalledWith("queue", CLEAR_POINT, undefined, undefined);
    await expect(canvas.getByTestId("gesture")).toHaveTextContent("idle");
  },
};

/** A point with no room: the held card starts at the nearest clear place, not on the card there. */
export const PlacementStartsFromAPointWithNoRoom: Story = {
  decorators: [boardHost(), canvasHarness()],
  args: { onPlace: fn() },
  render: (args) => (
    <>
      <OpenPaletteAt at={atOrders} />
      <ComponentPalette onPlace={args.onPlace} />
      <HeldAt />
      <OrdersAt />
    </>
  ),
  play: async ({ args, canvas, userEvent }) => {
    storeAdditions();

    await userEvent.type(
      await screen.findByRole("combobox", { name: "Search components" }),
      "queue",
    );
    await userEvent.keyboard("{Enter}");

    const ordersAt = canvas.getByTestId("orders-at").textContent;
    await waitFor(() => expect(canvas.getByTestId("held-at")).not.toBeEmptyDOMElement());
    await expect(canvas.getByTestId("held-at").textContent).not.toBe(ordersAt);
    await expect(args.onPlace).not.toHaveBeenCalled();
  },
};

/** The id the search field names as the active row, which must be the highlighted row or nothing. */
const expectFieldNamesTheHighlightedRow = async (field: HTMLElement) => {
  await waitFor(() => {
    const active = field.getAttribute("aria-activedescendant");
    const highlighted = screen.queryAllByRole("option", { selected: true });
    if (highlighted.length === 0) {
      expect(active).toBeNull();
      return;
    }
    expect(active).toBe(highlighted[0]?.id);
    expect(document.getElementById(active ?? "")).not.toBeNull();
  });
};

/**
 * A search and its clearing replace every row with new elements with new ids. The search field must
 * name the row that is highlighted now, or nothing when no row is. A stale id fails axe
 * (`aria-valid-attr-value`) and a screen reader announces a row that is not on screen.
 */
export const SearchKeepsTheFieldNamingTheHighlightedRow: Story = {
  beforeEach: () => {
    storeAdditions(THREE_ADDED);
  },
  play: async ({ step, userEvent }) => {
    const field = await screen.findByRole("combobox", { name: "Search components" });

    await step("the palette opens with the first row highlighted", async () => {
      await expectFieldNamesTheHighlightedRow(field);
    });

    await step("a search: the field names its first row", async () => {
      await userEvent.type(field, "pg");
      await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
      await expectFieldNamesTheHighlightedRow(field);
    });

    await step("cleared: the field names the first row of Frequently used", async () => {
      await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
      await waitFor(() => expect(screen.getAllByRole("option").length).toBeGreaterThan(1));
      await waitFor(() =>
        expect(screen.getByRole("option", { selected: true })).toHaveAccessibleName("App server"),
      );
      await expectFieldNamesTheHighlightedRow(field);
    });
  },
};

/**
 * A list with no row still holds one option, which says why, so a screen reader finds the listbox it
 * was promised. The search field names no row, and axe (run after this play function) has no
 * `aria-required-children` violation to report.
 */
export const EmptyListHoldsOneDisabledOption: Story = {
  play: async ({ step, userEvent }) => {
    storeAdditions();
    const field = await screen.findByRole("combobox", { name: "Search components" });

    await step("a search that matches nothing", async () => {
      await userEvent.type(field, "zzzz");
      const message = await screen.findByRole("option", { name: "No component matches." });
      await expect(message).toHaveAttribute("aria-disabled", "true");
      await expect(field).not.toHaveAttribute("aria-activedescendant");
    });
  },
};

/**
 * Opened by "Change component…", the palette names the node it changes, starts on the component
 * that the node has now and marks it, and says what a change keeps. A choice changes the node and places nothing.
 */
export const ChangesANode: Story = {
  render: () => (
    <>
      <ChangesOrders />
      <OrdersComponent />
      <BoardGesture />
    </>
  ),
  play: async ({ canvas, userEvent }) => {
    storeAdditions();
    const dialog = await screen.findByRole("dialog", { name: "Change Checkout API to…" });

    const current = within(dialog).getByRole("option", { name: "App server, now" });
    await expect(current).toBeVisible();
    await waitFor(() => expect(current).toHaveAttribute("aria-selected", "true"));
    await expect(within(dialog).getByText(/^Keeps its name and connections\./)).toBeVisible();

    await userEvent.click(within(dialog).getByRole("option", { name: "Worker" }));

    await waitFor(() => expect(canvas.getByTestId("orders-component")).toHaveTextContent("worker"));
    await expect(canvas.getByTestId("gesture")).toHaveTextContent("idle");
  },
};
