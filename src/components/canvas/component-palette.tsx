"use client";

import { useRef, useState } from "react";
import { useSyncExternalStore } from "react";

import { defaultFilter } from "cmdk";
import { getEdge, getNode } from "kzkt/design/lookup";
import { CATEGORY_LABELS } from "kzkt/registry/component";
import { Star } from "lucide-react";

import { findNearestClearSpot } from "@/board/arrange";
import { isClearSpot } from "@/board/clearance";
import { resolvePositions } from "@/board/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  useCommandState,
} from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/shared/utils/cn";

import {
  getFavouritesServerSnapshot,
  getFavouritesSnapshot,
  subscribeToFavourites,
  toggleStar,
} from "./component-preferences";
import { readInsertionCounts } from "./component-preferences";
import { useDesignStore } from "./design-provider";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { PalettePreview } from "./palette-preview";
import { components } from "./registry";

import type { Point } from "@/board/projection";
import type { PlacementSource } from "@/board/store";
import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

/** What `board.tsx` does with a chosen component — see its `placeHeld`. */
type PlaceComponent = (
  componentId: string,
  at: Point,
  from: PlacementSource | undefined,
  onto: string | undefined,
) => void;

export interface ComponentPaletteProps {
  /**
   * Where a chosen component actually gets written.
   *
   * Only a clicked port dot calls it. Every other route ARMS a placement and the
   * board's own click commits it, which is why this took no prop until now — a
   * clicked dot has already decided where, so there is no click left to wait for.
   */
  onPlace: PlaceComponent;
}
import type { KeyboardEvent } from "react";

/**
 * The catalogue, over the middle of the board, on Cmd/Ctrl+Shift+P.
 *
 * The second way a component gets added, and until now there was only one:
 * drag a port, release on empty board, pick from a ranked menu. That gesture is
 * fast, contextual and creates the edge in the same motion, so it stays exactly
 * as it is — this does not replace it and there is no setting choosing between
 * them. What it adds is the two things a port drag cannot do. You cannot BROWSE
 * nineteen components through a menu that opens mid-gesture and shows five of
 * them until you ask for more. And you cannot put a node down before you know
 * what it connects to, which is how people actually sketch.
 *
 * `ROADMAP.md` locked drag-from-port as the primary affordance "with `/` as the
 * keyboard route", and the keyboard route was never built. This is it, on the
 * shortcut a command palette has everywhere, so the missing route is the one
 * this closes rather than a reversal of that decision.
 *
 * **Summoned, not docked.** It was a panel fixed to the board's corner first,
 * and a catalogue that is always up is a catalogue permanently covering part of
 * the thing it adds to. A node lands at the CAMERA FOCUS — the world point under
 * the middle of the viewport — so it arrives where the user is already
 * looking, and the dialog dismisses on the way.
 *
 * **No `accepts` ranking here, and there cannot be one.** The port drag ranks
 * because it knows what you dragged FROM; a palette has no source. Invariant 7
 * is untouched: `accepts` still sorts the menu that has something to sort
 * against, and still forbids nothing anywhere.
 *
 * A node arrives UNCONNECTED, which was already legal — `findIntegrityProblems`
 * does not flag an orphan, and the traffic bar reports a dash rather than a
 * perfect system when nothing is wired. Invariant 6 is why that is fine:
 * incompleteness lowers confidence, never availability.
 *
 * ── Starring is a key, not a control in the row ─────────────────────
 *
 * Point at a component and press ⇧⏎. The star it draws is a mark, not a button,
 * and that is the design rather than a workaround for the constraint below — a
 * row you can also aim at is a row with two targets in it.
 *
 * The constraint is real too, and it is why no version of an inline star
 * survives. `Command` is `cmdk`, whose list is `role="listbox"` and whose every
 * row is `role="option"` — both written AFTER the caller's props are spread, so
 * neither can be overridden. A listbox may contain no focusable element
 * ANYWHERE: inside a row the axe pass fails `nested-interactive`, beside the
 * row it fails `aria-required-children`, and `tabIndex={-1}` does not help
 * because axe counts programmatically focusable as focusable. All three were
 * built and all three failed.
 *
 * The row says whether it is starred twice over: the drawn star, and its own
 * accessible name.
 */

const FAVOURITES = "Favourites";

/**
 * What a row is called in `cmdk`'s own index.
 *
 * The name, so typing "sql" finds the SQL Store rather than matching an id
 * nobody sees; the category rides along, so "storage" finds all of them. Unique
 * per row, which `cmdk` needs — it keys both the highlight and its mounted-item
 * registry by value.
 */
/** The component behind the node an edge is being pulled from. */
const sourceComponent = (
  nodeId: string,
  design: Design,
): { component: ComponentDefinition } | undefined => {
  const node = getNode(design, nodeId);
  const component = node ? components.get(node.componentId) : undefined;
  return component ? { component } : undefined;
};

export const rowValue = (component: ComponentDefinition): string =>
  `${component.title} ${CATEGORY_LABELS[component.category]}`;

/**
 * The product a search found this component by, when its name did not. A row that answers
 * "Postgres" with "SQL Store" has to say why, or it reads as a wrong match (A41).
 */
const matchedProduct = (component: ComponentDefinition, search: string): string | undefined => {
  const query = search.trim().toLowerCase();
  if (query === "" || component.title.toLowerCase().includes(query)) return undefined;
  return component.products?.find((product) => product.toLowerCase().includes(query));
};

/** Below a close match on the name, so "Redis" still lists Cache above a looser name match. */
const PRODUCT_MATCH_SCORE = 0.5;

/**
 * Above every loose letter match on a name, and below an exact name. "SQS" is the whole of
 * "Amazon SQS", and it scored under "SQL store", whose letters it also spells in order.
 */
const EXACT_PRODUCT_MATCH_SCORE = 0.95;

const splitIntoWords = (text: string): string[] => text.split(/[^a-z0-9]+/);

/**
 * `cmdk`'s own fuzzy score on the name and the category, and a product only by substring, or by
 * a whole word of it. The default filter reads keywords as a loose subsequence too, and across
 * nineteen lists of products that matched "queue" to the Worker through
 * "BullMQ … Temporal worker … consumer".
 */
export const paletteFilter = (value: string, search: string, keywords?: string[]): number => {
  const query = search.trim().toLowerCase();
  const products = (keywords ?? []).map((keyword) => keyword.toLowerCase());
  const isExactProductMatch =
    query !== "" &&
    products.some((product) => product === query || splitIntoWords(product).includes(query));
  const isProductMatch = query !== "" && products.some((product) => product.includes(query));
  const productScore = isExactProductMatch
    ? EXACT_PRODUCT_MATCH_SCORE
    : isProductMatch
      ? PRODUCT_MATCH_SCORE
      : 0;
  return Math.max(defaultFilter(value, search), productScore);
};

/** Registry order within a category, categories in first-seen order. */
const byCategory = (list: ComponentDefinition[]): [string, ComponentDefinition[]][] => {
  const grouped = new Map<string, ComponentDefinition[]>();

  for (const component of list) {
    const heading = CATEGORY_LABELS[component.category];
    const existing = grouped.get(heading);
    if (existing) existing.push(component);
    else grouped.set(heading, [component]);
  }

  return [...grouped];
};

export function ComponentPalette({ onPlace }: ComponentPaletteProps) {
  const interaction = useInteractionStore();
  const isOpen = useInteraction((state) => state.isPaletteOpen);

  return (
    <CommandDialog
      open={isOpen}
      onOpenChange={(open) => {
        interaction.getState().setPaletteOpen(open);
      }}
      title="Components"
      description="Search the catalogue and place a component on the board"
      // Both, and the second is the one that does the work: `DialogContent`
      // caps itself at `sm:max-w-sm`, so a width alone is silently ignored
      // above that breakpoint — which is every desktop this is used on.
      className="w-[44rem] sm:max-w-[44rem]"
      // The board is the thing being added to, so it stays legible: no dim and
      // no blur, just a surface over it. `bg-transparent` rather than no
      // overlay at all — the backdrop is what a click outside lands on.
      overlayClassName="bg-transparent supports-backdrop-filter:backdrop-blur-none"
    >
      <PaletteBody onPlace={onPlace} />
    </CommandDialog>
  );
}

/**
 * Everything inside the dialog, which is everything that can hold state.
 *
 * Its own component so that the search and the scope **die with the dialog**.
 * A scope is about this visit rather than a preference — reopening on a
 * filtered list would make ⌘⇧P show three rows or nineteen with nothing on
 * screen to say which is coming — and the honest way to express that is a
 * lifetime, not an effect that resets two fields on close.
 */
function PaletteBody({ onPlace }: ComponentPaletteProps) {
  const designStore = useDesignStore();
  const interaction = useInteractionStore();
  const listRef = useRef<HTMLDivElement>(null);
  const [isScoped, setScoped] = useState(false);
  // Controlled only so Backspace can tell an empty field from a typed one.
  // `cmdk` filters on this value either way.
  const [search, setSearch] = useState("");

  // `localStorage` is an external system, so this is the primitive for reading
  // one: no effect, no hydration mismatch, and a second tab's star arrives here
  // rather than sitting stale. See `component-preferences.ts`.
  const favourites = useSyncExternalStore(
    subscribeToFavourites,
    getFavouritesSnapshot,
    getFavouritesServerSnapshot,
  );

  const all = [...components.values()];
  const favouriteComponents = all.filter((component) => favourites.has(component.id));
  /*
   * Either the whole catalogue by category, or the scope — never both.
   *
   * A Starred GROUP fixed above the categories was the first shape, and it
   * listed a component twice: once starred, once where it has always lived. Two
   * rows for one component is noise in a nineteen-row list, and it cost real
   * correctness — `cmdk` keys both the highlight and its mounted-item registry
   * by value, so the two rows fought over which was selected.
   *
   * The scope replaces it. Nothing is duplicated, the catalogue keeps its full
   * height, and the star marks a component in place, which is the question the
   * group could not answer from inside a category.
   */
  // Keyed by the `value` each row hands `cmdk`, which is what the brief reads
  // the highlight back as — one spelling, written once.
  const byValue = new Map(all.map((component) => [rowValue(component), component]));
  const matchedProducts = new Map(
    all.map((component) => [component.id, matchedProduct(component, search)]),
  );

  /*
   * Opened FROM a port, the list answers a narrower question.
   *
   * The port says what it usually reaches, and this browser says what has
   * actually been hung off an archetype like this one before. Both are
   * orderings — `accepts` RANKS and never forbids (invariant 7), so everything
   * stays listed and stays selectable. What the second group does is say so out
   * loud: a component outside `accepts` is unusual here, not unavailable, and a
   * user who picks one gets a rule finding rather than a refusal.
   */
  const pulledEdge = useInteraction((state) =>
    state.gesture.kind === "newEdge" ? state.gesture : undefined,
  );
  const heldEnd = useInteraction((state) =>
    state.gesture.kind === "edgeEnd" ? state.gesture : undefined,
  );

  /*
   * The end waiting on an answer, however it came to be loose.
   *
   * A port pulled into empty space and an end lifted off an existing edge ask
   * the palette the same question — what should this reach? — so one shape
   * arms both, and `repoints` is the whole of the difference: with it,
   * `planPlaceNode` MOVES the edge it names instead of minting one, which
   * is what keeps the edge's mode, fan-out, timeout and retries.
   */
  const askingEnd = ((): PlacementSource | undefined => {
    if (pulledEdge)
      return {
        nodeId: pulledEdge.fromNodeId,
        // Spread rather than assigned, because `exactOptionalPropertyTypes` distinguishes
        // "no port" from "the port undefined" — and a datastore's pull genuinely has none.
        ...(pulledEdge.fromPortName === undefined ? {} : { port: pulledEdge.fromPortName }),
        side: pulledEdge.fromSide,
      };
    if (!heldEnd) return undefined;

    const edge = getEdge(designStore.getState().design, heldEnd.edgeId);
    const anchored = heldEnd.end === "from" ? edge?.to : edge?.from;
    if (!anchored) return undefined;

    return {
      nodeId: heldEnd.pinnedEndNodeId,
      ...(anchored.port ? { port: anchored.port } : {}),
      side: heldEnd.pinnedEndSide,
      repoints: { edgeId: heldEnd.edgeId, end: heldEnd.end },
    };
  })();

  /*
   * Suggestions rank what comes AFTER something, so they need the anchored end
   * to be the edge's source. A `to` end lifted off an edge qualifies — the
   * `from` it still hangs from is a source. A `from` end does not: its anchor is
   * the TARGET, and "usually after Object Store" would rank the list backwards.
   * The ordinary category listing is the honest answer there.
   */
  /*
   * Where the node goes when a CLICK on a port dot asked: the side is the direction. It changes
   * what choosing a row DOES, so the footer has to say so too, or the palette promises a step it
   * will not take. `grow-node.ts`.
   */
  const landsWhereAsked = pulledEdge?.landsAt;

  /*
   * The point the opening named: the end of a pull, a double-click, or "Add node". The card lands
   * there when a placement click there would land it, and a placement starts there when it would not.
   * ADR-044.
   */
  const pointedAt = useInteraction((state) => state.palettePoint);
  const isPointedAtClear =
    pointedAt !== undefined &&
    isClearSpot(resolvePositions(designStore.getState().design), pointedAt);
  const landsAt = landsWhereAsked ?? (isPointedAtClear ? pointedAt : undefined);

  const asksWhatFollows = askingEnd && askingEnd.repoints?.end !== "from";
  const source =
    asksWhatFollows && askingEnd
      ? sourceComponent(askingEnd.nodeId, designStore.getState().design)
      : undefined;
  const accepts = source?.component.ports.out?.find(
    (port) => port.key === askingEnd?.port,
  )?.accepts;
  const used = source ? readInsertionCounts(source.component.archetype) : undefined;

  const isSuggested = (component: ComponentDefinition) =>
    accepts?.includes(component.archetype) ?? false;
  const byUse = (left: ComponentDefinition, right: ComponentDefinition) =>
    (used?.get(right.id) ?? 0) - (used?.get(left.id) ?? 0);

  /*
   * The headings say WHICH, and the field says what for.
   *
   * They named the source component — "Usually after App Server" — and the pair
   * was then long twice over and unbalanced against its other half. The context
   * belongs in the field, once, where a user is already looking: two short
   * parallel headings sort the list, and the placeholder says what it is being
   * sorted FOR.
   */
  const suggested: [string, ComponentDefinition[]][] = [
    ["Suggested", all.filter(isSuggested).sort(byUse)],
    ["Everything else", all.filter((component) => !isSuggested(component)).sort(byUse)],
  ];

  /*
   * Armed from a port, the field names the node the edge came out of — because
   * the headings no longer do, and a user mid-gesture should not have to
   * remember which port they pulled.
   */
  const searchPlaceholder = source
    ? `Search to follow ${source.component.title}`
    : isScoped
      ? "Search favourites"
      : "Search components";

  const listedGroups: [string, ComponentDefinition[]][] = source
    ? suggested.filter(([, list]) => list.length > 0)
    : isScoped
      ? [[FAVOURITES, favouriteComponents]]
      : byCategory(all);

  /*
   * A search is one list. `cmdk` ranks the rows of a group and leaves the groups where they
   * are, so with the headings kept, a CDN that matched exactly sat under "Everything else"
   * and Return took the first row of "Suggested" instead.
   */
  const isSearching = search.trim() !== "";
  const groups: [string, ComponentDefinition[]][] = isSearching
    ? [["", listedGroups.flatMap(([, list]) => list)]]
    : listedGroups;

  /**
   * The row a key acts on: the one under the pointer, else the highlighted one.
   *
   * Read out of the DOM rather than from a second copy of state. `:hover` is
   * the row under the pointer, exactly; `aria-selected` is the row the arrows
   * reached, which is what makes the keys work with no pointer at all.
   */
  const targetComponent = (): string | undefined => {
    const row =
      listRef.current?.querySelector("[cmdk-item]:hover") ??
      listRef.current?.querySelector('[cmdk-item][aria-selected="true"]');
    return row?.getAttribute("data-component") ?? undefined;
  };

  /**
   * Every key the palette adds, on the field, because the field always has it.
   *
   * **On the INPUT and not the window, and that is what makes ⇧⏎ possible at
   * all.** `cmdk` handles Enter on its root and does not check `shiftKey` — it
   * prevents the default and selects whatever is highlighted, regardless. The
   * input is a descendant of that root, so a handler here runs first and
   * `stopPropagation` is what stops one keystroke both starring a component and
   * placing it.
   *
   * ── The three keys ──────────────────────────────────────────
   *
   * `⇧⏎` stars, which is a VARIANT of what `⏎` does to the same row rather than
   * a letter to memorise. Two letters one apart — ⌥Q then ⌥F, then ⌥F and ⌥S —
   * were tried and were confusable in both spellings, and "starred" wants the
   * letter S for showing them anyway.
   *
   * `⌥S` shows only the starred. A modifier because the field owns every
   * unmodified character: a bare S is somebody typing "sql", not a shortcut.
   *
   * `Backspace` leaves the scope, but only on an EMPTY field — inside a search
   * it is an ordinary Backspace, so correcting a typo never drops the scope.
   */
  const onFieldKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && event.shiftKey) {
      const componentId = targetComponent();
      if (!componentId) return;

      event.preventDefault();
      event.stopPropagation();
      toggleStar(componentId);
      return;
    }

    // `event.code`, because ⌥S does not deliver `key` "s" — a Mac layout makes
    // it "ß". The physical key is the thing being pressed either way, which is
    // the trap `keyboard-controls.ts` records for Cmd+Shift+P.
    if (event.code === "KeyS" && event.altKey && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      setScoped(!isScoped);
      return;
    }

    if (event.key !== "Backspace" || search !== "" || !isScoped) return;
    event.preventDefault();
    setScoped(false);
  };

  /**
   * Choosing a row ARMS placement rather than placing anything.
   *
   * The node lands where you put it — which is what the docked palette's drag
   * gave and the dialog took away, now with a keyboard route the drag never had.
   * Nothing is written to the document until the click that commits it, so
   * choosing the wrong row costs a keystroke rather than an undo.
   *
   * It starts at the point the opening named, or else at the CAMERA FOCUS rather than under the
   * pointer. Somebody who armed this from the keyboard has not touched the mouse, and a ghost
   * that appeared wherever the cursor was resting would put the node somewhere they never
   * looked. The first pointer MOVE takes it from there. When that point is crowded, the ghost
   * starts at the nearest clear place instead, so it does not open red on the card beneath it.
   */
  const chooseComponent = (component: ComponentDefinition) => {
    const { camera, setGesture, setPaletteOpen, snapStep } = interaction.getState();

    /*
     * The opening already decided where, so there is nothing left to aim. Arming a ghost here
     * would hand back the job the pull, the click or the double-click already did. ADR-044.
     */
    if (landsAt) {
      setPaletteOpen(false);
      setGesture({ kind: "idle" });
      onPlace(component.id, landsAt, askingEnd, undefined);
      return;
    }

    const wanted = pointedAt ?? { x: camera.focusX, y: camera.focusY };
    const startsAt =
      findNearestClearSpot(resolvePositions(designStore.getState().design), wanted, snapStep) ??
      wanted;

    setGesture({
      kind: "placement",
      component: component.id,
      at: startsAt,
      // The end that asked the question comes along, so positioning the node
      // drags the connection with it.
      from: askingEnd,
    });
    setPaletteOpen(false);
  };

  return (
    <Command
      // `loop` so the arrow keys wrap rather than stopping dead at either end
      // of a short filtered list.
      loop
      filter={paletteFilter}
      // The field's accessible name, and it has to come from here: `cmdk`
      // points the input's `aria-labelledby` at a hidden label it renders from
      // this prop, and an `aria-label` on the input loses to it — silently,
      // leaving the field with no name at all.
      label="Search components"
      // `Command` pads by 1 all round, which puts the field four pixels off the
      // top edge — tight for the first thing in a summoned dialog. The other
      // three sides stay where the rows want them.
      // A fixed height, so the dialog is the same box whether the brief is
      // open or shut: expanding changes the split between the list and the
      // strip, never the outline the user is aiming inside.
      className="h-[26rem] pt-2"
    >
      {/* `mx-1` puts this row on the same left and right edges as the rows
          below it: `Command` pads by 1 and `CommandGroup` pads by 1 again. */}
      <div className="mx-1 flex items-center gap-1">
        <CommandInput
          /*
           * `autoFocus`, because every key the palette adds is bound to this
           * field and the dialog's own initial focus lands a tick later. Without
           * it, a ⇧⏎ pressed straight after opening reaches the popup instead
           * and stars nothing — which is a race, so it passed by hand and failed
           * in the story suite.
           */
          autoFocus
          value={search}
          onValueChange={setSearch}
          onKeyDown={onFieldKeyDown}
          placeholder={searchPlaceholder}
          // `outline`, so the count reads as a fact about the list rather than
          // as something to press. A filled chip is a second surface inside the
          // field's own, and `default` is the canvas blue, which on a field
          // somebody is typing in looks like an action.
          trailing={
            <Badge
              variant="outline"
              className="shrink-0 font-mono text-muted-foreground tabular-nums"
            >
              <MatchCount />
            </Badge>
          }
        />

        <Button
          type="button"
          variant="ghost"
          // `icon`, not `icon-sm`: `size-8` is the field's own `h-8`, so the
          // two sit as one row rather than as a control floating beside a box.
          size="icon"
          aria-pressed={isScoped}
          aria-label="Show favourites only"
          onClick={() => {
            setScoped(!isScoped);
          }}
          className="shrink-0"
        >
          {/* Always filled — solid is the CONTROL, outline is the mark a row
              wears. What the scope changes is the colour, not the weight. */}
          <Star
            aria-hidden
            className={cn("fill-current", isScoped ? "text-starred" : "text-foreground")}
          />
        </Button>
      </div>

      {/* Two columns under the one field: the list, and the entry for whatever
          is highlighted in it. The brief is `hidden` below `md` — a pane that
          squeezed the list on a narrow viewport would cost the palette the
          thing it is for. */}
      <div className="flex min-h-0 flex-1">
        <CommandList ref={listRef} className="max-h-none min-h-0 flex-1">
          <CommandEmpty>
            {isScoped && favouriteComponents.length === 0
              ? "Nothing in favourites yet. ⇧⏎ on a component adds it."
              : "No component matches."}
          </CommandEmpty>

          {groups.map(([heading, list]) => (
            <CommandGroup key={heading} heading={heading === "" ? undefined : heading}>
              {list.map((component) => (
                <CommandItem
                  key={`${heading}:${component.id}`}
                  value={rowValue(component)}
                  keywords={component.products ?? []}
                  // What Q reads back off the row under the pointer.
                  data-component={component.id}
                  // What the star says visually. A screen reader gets it here
                  // rather than from the mark, since the mark is decoration.
                  aria-label={
                    favourites.has(component.id) ? `${component.title}, favourite` : component.title
                  }
                  onSelect={() => {
                    chooseComponent(component);
                  }}
                >
                  <span className="min-w-0 flex-1 truncate">
                    {component.title}
                    {matchedProducts.get(component.id) !== undefined && (
                      <span className="text-muted-foreground">
                        {" "}
                        · {matchedProducts.get(component.id)}
                      </span>
                    )}
                  </span>

                  {/*
                  A MARK, never a control — an `<svg>` inside a `role="option"`
                  is legal where a button is not, which is the whole reason this
                  is drawn rather than pressed. It answers "is this one starred"
                  from inside a category, where the ⌥S list is somewhere the
                  user is not looking.

                  Outlined and grey rather than the toggle's filled amber:
                  nineteen rows with a bright mark on some of them is a list
                  that looks like it is reporting a problem. The control that
                  CHANGES what is listed pops; the marks it leaves behind are
                  drawn the way a hairline is.
                */}
                  {favourites.has(component.id) && (
                    <Star aria-hidden className="size-3.5 text-muted-foreground" />
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
        </CommandList>

        <PalettePreview byValue={byValue} />
      </div>

      {/* `-mx-1 -mb-1` past `Command`'s own padding, so the bar meets the
          panel on all three of its edges — bleeding sideways while stopping
          four pixels short of the bottom is the shape of an accident. Its own
          `py-2` is what keeps the keys off the edge, and `px-4` puts them in
          the same column as the row text above. */}
      <p className="-mx-1 -mb-1 flex shrink-0 items-center gap-1.5 border-t border-border px-4 py-2 text-sm text-muted-foreground">
        <Kbd>⏎</Kbd> {landsAt ? "add" : "place"} <Kbd>⇧⏎</Kbd> favourite <Kbd>⌥S</Kbd>{" "}
        {FAVOURITES.toLowerCase()}
      </p>
    </Command>
  );
}

/**
 * How many rows the list is showing, which is not how many exist.
 *
 * `cmdk` does the filtering, so it is the only thing that knows — and a badge
 * inside a search field reading 19 while one row is on screen is answering a
 * question nobody asked.
 */
function MatchCount() {
  return <>{useCommandState((state) => state.filtered.count)}</>;
}
