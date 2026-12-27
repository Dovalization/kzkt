"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSyncExternalStore } from "react";

import { toComponentChange } from "kzkt/design/change-component";
import { getEdge, getNode } from "kzkt/design/lookup";
import { CATEGORY_LABELS, CATEGORY_ORDER } from "kzkt/registry/component";
import { Lightbulb, SquarePlus, X } from "lucide-react";

import { findNearestClearSpot } from "@/board/arrange";
import { isClearSpot } from "@/board/clearance";
import { resolvePositions } from "@/board/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  useCommandState,
} from "@/components/ui/command";
import { DialogClose } from "@/components/ui/dialog";
import { TYPE_ICON } from "@/components/ui/icons";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useKeyNames } from "@/components/ui/use-key-names";
import { typeIconName } from "@/shared/lib/component-icons";
import { cn } from "@/shared/utils/cn";

import {
  getFrequentlyUsedServerSnapshot,
  getFrequentlyUsedSnapshot,
  subscribeToFrequentlyUsed,
} from "./component-preferences";
import { readInsertionCounts } from "./component-preferences";
import { useDesign, useDesignStore } from "./design-provider";
import { SELECTION_ACTIONS_ATTRIBUTE } from "./inspector/selection-actions-menu";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { PalettePreview } from "./palette-preview";
import { findMatchedProduct, findMatchingComponents } from "./palette-search";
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
import type { KeyboardEvent, ReactNode } from "react";

/** Marks the toolbar button that opens the palette, which takes the focus back when it closes. */
export const PALETTE_BUTTON_ATTRIBUTE = "data-palette-button";

/**
 * The catalogue, over the middle of the board, on Cmd/Ctrl+Shift+P.
 *
 * The second way a component gets added, beside the port drag, which stays as it is. A node lands at
 * the CAMERA FOCUS, and the dialog dismisses on the way.
 *
 * **No `accepts` ranking here, and there cannot be one.** The port drag ranks because it knows what you
 * dragged FROM; a palette has no source (invariant 7).
 *
 * A node arrives UNCONNECTED, which is legal: incompleteness lowers confidence, never availability
 * (invariant 6).
 */

const FREQUENTLY_USED = "Frequently used";

const CHANGE_NOTE =
  "Keeps its name and edges. Settings that the new component doesn't have are dropped; undo brings them back.";

/** The node the palette changes, and what it is called, or nothing when the palette places. */
const useChangingNode = () => {
  const changeNodeId = useInteraction((state) => state.paletteChangeNodeId);
  const node = useDesign((state) =>
    changeNodeId === undefined ? undefined : getNode(state.design, changeNodeId),
  );
  if (!node) return undefined;

  const name = node.label ?? components.get(node.componentId)?.title ?? node.componentId;
  return { node, name };
};

/** The component behind the node an edge is being pulled from. */
const sourceComponent = (
  nodeId: string,
  design: Design,
): { component: ComponentDefinition } | undefined => {
  const node = getNode(design, nodeId);
  const component = node ? components.get(node.componentId) : undefined;
  return component ? { component } : undefined;
};

/**
 * What a row is called in `cmdk`'s own index, which keys both the highlight and its mounted-item
 * registry by it. A component listed twice, in "Frequently used" and in its category, needs a value
 * for each row, or both rows light up together.
 */
export const rowValue = (component: ComponentDefinition, group = ""): string =>
  `${group === FREQUENTLY_USED ? `${FREQUENTLY_USED}: ` : ""}${component.title}`;

/** Registry order within a category, categories in the order of `CATEGORY_ORDER`. */
const byCategory = (list: ComponentDefinition[]): [string, ComponentDefinition[]][] =>
  CATEGORY_ORDER.map((category): [string, ComponentDefinition[]] => [
    CATEGORY_LABELS[category],
    list.filter((component) => component.category === category),
  ]).filter(([, members]) => members.length > 0);

interface PaletteTitleBarProps {
  /** The component of the node that the palette changes. */
  component: ComponentDefinition | undefined;
  /** The name of that node, or nothing when the palette places. */
  changing: string | undefined;
}

export function ComponentPalette({ onPlace }: ComponentPaletteProps) {
  const interaction = useInteractionStore();
  const isOpen = useInteraction((state) => state.isPaletteOpen);
  const changing = useChangingNode();
  const wasChangingRef = useRef(false);
  const title = changing ? `Change ${changing.name} to…` : "Add a component";
  const description = changing
    ? "Search the catalogue and choose the node's new component"
    : "Search the catalogue and place a component on the board";

  const isChanging = changing !== undefined;
  useEffect(() => {
    if (isOpen) wasChangingRef.current = isChanging;
  }, [isOpen, isChanging]);

  // The palette opens from the store and not from a trigger, so by default the focus goes back to
  // the last control that held it, which can be an info mark anywhere on the page.
  const findFocusAfterClose = (): HTMLElement | boolean => {
    const opener = wasChangingRef.current ? SELECTION_ACTIONS_ATTRIBUTE : PALETTE_BUTTON_ATTRIBUTE;
    return document.querySelector<HTMLElement>(`[${opener}]`) ?? true;
  };

  return (
    <CommandDialog
      open={isOpen}
      finalFocus={findFocusAfterClose}
      onOpenChange={(open) => {
        interaction.getState().setPaletteOpen(open);
      }}
      title={title}
      description={description}
      // Both, and the second is the one that does the work: `DialogContent`
      // caps itself at `sm:max-w-sm`, so a width alone is silently ignored
      // above that breakpoint — which is every desktop this is used on.
      className="w-[44rem] sm:max-w-[44rem]"
      // The board is the thing being added to, so it stays legible: no dim and
      // no blur, just a surface over it. `bg-transparent` rather than no
      // overlay at all — the backdrop is what a click outside lands on.
      overlayClassName="bg-transparent supports-backdrop-filter:backdrop-blur-none"
    >
      <PaletteBody key={changing?.node.id ?? "place"} onPlace={onPlace} />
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
  const changing = useChangingNode();
  const inputRef = useRef<HTMLInputElement>(null);
  const keys = useKeyNames();
  // A change starts on the node's own component, so the palette opens where the node is now.
  const currentComponent = changing ? components.get(changing.node.componentId) : undefined;
  const [highlightedValue, setHighlightedValue] = useState(
    currentComponent ? rowValue(currentComponent) : "",
  );
  const [search, setSearch] = useState("");

  // `localStorage` is an external system, so this is the primitive for reading one: no effect, no
  // hydration mismatch, and an addition in a second tab arrives here. See `component-preferences.ts`.
  const frequentlyUsedIds = useSyncExternalStore(
    subscribeToFrequentlyUsed,
    getFrequentlyUsedSnapshot,
    getFrequentlyUsedServerSnapshot,
  );

  const all = [...components.values()];
  const frequentlyUsed = frequentlyUsedIds.flatMap((componentId) => {
    const component = components.get(componentId);
    return component ? [component] : [];
  });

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

  // Armed from a port, the field names the node the edge came out of, because the headings do not.
  const searchPlaceholder = source
    ? `Search to follow ${source.component.title}`
    : "Search components";

  /*
   * "Frequently used" comes first, and its components stay in their own categories too. A pull has
   * none: "Suggested" already orders that list by what was added after this kind of component.
   */
  const listedGroups: [string, ComponentDefinition[]][] = source
    ? suggested.filter(([, list]) => list.length > 0)
    : [
        ...(frequentlyUsed.length > 0
          ? [[FREQUENTLY_USED, frequentlyUsed] as [string, ComponentDefinition[]]]
          : []),
        ...byCategory(all),
      ];

  /*
   * A search is one list, in the order of the match, with no headings and no component twice. The
   * palette filters and orders the rows itself: `cmdk` ranks the rows of a group and leaves the
   * groups where they are, and sorts only the rows already in the DOM.
   */
  const buildGroups = (text: string): [string, ComponentDefinition[]][] =>
    text.trim() === "" ? listedGroups : [["", findMatchingComponents(all, text)]];
  const groups = buildGroups(search);
  const shownCount = new Set(groups.flatMap(([, list]) => list.map((component) => component.id)))
    .size;

  // The value each row hands `cmdk`, which is what the brief reads the highlight back as.
  const byValue = new Map(
    listedGroups.flatMap(([heading, list]) =>
      list.map((component) => [rowValue(component, heading), component] as const),
    ),
  );

  /** A new search highlights its first row, which Return then adds. */
  const handleSearchChange = (text: string) => {
    setSearch(text);
    const [firstGroup] = buildGroups(text);
    const firstComponent = firstGroup?.[1][0];
    setHighlightedValue(firstComponent ? rowValue(firstComponent, firstGroup[0]) : "");
  };

  /** The × in the field clears the search, and the focus stays in the field. */
  const clearSearch = () => {
    handleSearchChange("");
    inputRef.current?.focus();
  };

  /** Escape clears a search first, and closes the palette at the second press. */
  const onFieldKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Escape" || search === "") return;
    event.preventDefault();
    event.stopPropagation();
    handleSearchChange("");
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

    if (changing) {
      setPaletteOpen(false);
      if (component.id === changing.node.componentId) return;

      const { design, dispatch } = designStore.getState();
      dispatch(
        toComponentChange(changing.node, component, design.edges),
        `changed ${changing.name} to ${component.title}`,
      );
      return;
    }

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
      value={highlightedValue}
      onValueChange={setHighlightedValue}
      // The palette filters and orders the rows itself, with `findMatchingComponents`.
      shouldFilter={false}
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
      className="h-[28rem] pt-0"
    >
      {/* `mx-1` puts this row on the same left and right edges as the rows
          below it: `Command` pads by 1 and `CommandGroup` pads by 1 again. */}
      <KeepActiveDescendantCurrent />
      <PaletteTitleBar component={currentComponent} changing={changing?.name} />
      <div className="mx-1 flex items-center">
        <CommandInput
          /*
           * `autoFocus`, because every key the palette adds is bound to this field and the dialog's
           * own initial focus lands a tick later.
           */
          autoFocus
          ref={inputRef}
          value={search}
          onValueChange={handleSearchChange}
          onKeyDown={onFieldKeyDown}
          placeholder={searchPlaceholder}
          trailing={search === "" ? undefined : <ClearSearchButton onClear={clearSearch} />}
        />
      </div>

      {/* Two columns under the one field: the list, and the entry for whatever
          is highlighted in it. The brief is `hidden` below `md` — a pane that
          squeezed the list on a narrow viewport would cost the palette the
          thing it is for. */}
      <div className="flex min-h-0 flex-1">
        <CommandList className="max-h-none min-h-0 flex-1">
          <EmptyListOption>No component matches.</EmptyListOption>

          {groups.map(([heading, list]) => (
            <CommandGroup
              key={heading}
              heading={heading === "" ? undefined : heading}
              className="py-0.5 **:[[cmdk-group-heading]]:pt-1 **:[[cmdk-group-heading]]:pb-0.5"
            >
              {list.map((component) => {
                const isCurrent = component.id === changing?.node.componentId;
                const rowLabel = isCurrent ? `${component.title}, now` : component.title;
                const matchedProduct = findMatchedProduct(component, search);
                return (
                  <CommandItem
                    key={`${heading}:${component.id}`}
                    value={rowValue(component, heading)}
                    data-component={component.id}
                    aria-label={rowLabel}
                    className="text-muted-foreground"
                    onSelect={() => {
                      chooseComponent(component);
                    }}
                  >
                    <ComponentRowIcon component={component} />
                    <span className="min-w-0 flex-1 truncate">
                      {component.title}
                      {matchedProduct !== undefined && (
                        <span className="text-muted-foreground"> · {matchedProduct}</span>
                      )}
                    </span>
                    {isCurrent && (
                      <span aria-hidden className="text-xs text-muted-foreground">
                        now
                      </span>
                    )}
                  </CommandItem>
                );
              })}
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
      {changing ? (
        <div className="-mx-1 -mb-1 flex shrink-0 items-start gap-2 bg-muted px-4 py-2 text-xs text-muted-foreground">
          <Lightbulb aria-hidden className="mt-px size-3.5 shrink-0" />
          <p className="flex-1">{CHANGE_NOTE}</p>
          <FoundCount found={shownCount} total={all.length} />
        </div>
      ) : (
        <div className="-mx-1 -mb-1 flex shrink-0 items-center gap-1.5 bg-muted px-4 py-2 text-xs text-muted-foreground [&_[data-slot=kbd]]:bg-accent">
          <Kbd>{keys.enter}</Kbd>
          <span className="flex-1">Add</span>
          <FoundCount found={shownCount} total={all.length} />
        </div>
      )}
    </Command>
  );
}

/** `cmdk` takes a Return from anywhere inside it and chooses the highlighted row. */
const keepReturnFromTheList = (event: KeyboardEvent) => {
  if (event.key === "Enter") event.stopPropagation();
};

/** What the palette is for, in the title bar that a dialog has. */
function PaletteTitleBar({ component, changing }: PaletteTitleBarProps) {
  const Icon = component ? TYPE_ICON[typeIconName(component)] : SquarePlus;
  // A component's icon has the colour that it has in every link to a node.
  const tone = component ? "text-canvas-edge" : "text-muted-foreground";
  const title = changing === undefined ? "Add a component" : `Change ${changing} to…`;

  return (
    <div className="-mx-1 mb-2 flex min-h-10 shrink-0 items-center gap-2.5 bg-muted py-1.5 pr-2 pl-4">
      <Icon aria-hidden className={cn("size-4 shrink-0", tone)} />
      <p className="min-w-0 flex-1 text-base leading-6 font-semibold wrap-anywhere">{title}</p>
      <DialogClose
        render={<Button type="button" variant="ghost" size="icon-sm" />}
        onKeyDown={keepReturnFromTheList}
      >
        <X aria-hidden />
        <span className="sr-only">Close</span>
      </DialogClose>
    </div>
  );
}

/**
 * How many rows the list is showing, which is not how many exist.
 *
 * `cmdk` does the filtering, so it is the only thing that knows — and a badge
 * inside a search field reading 19 while one row is on screen is answering a
 * question nobody asked.
 */
/** The component's own mark, the one its card wears on the board. */
function ComponentRowIcon({ component }: { component: ComponentDefinition }) {
  const Icon = TYPE_ICON[typeIconName(component)];
  return <Icon aria-hidden className="text-muted-foreground" />;
}

/** How many components the list shows, of how many there are. A component listed twice counts once. */
function FoundCount({ found, total }: { found: number; total: number }) {
  return (
    <Badge variant="outline" className="shrink-0 font-mono tabular-nums">
      <span aria-hidden>
        <span className="text-foreground">{found}</span>
        <span className="text-muted-foreground"> / {total}</span>
      </span>
      <span className="sr-only">
        {found} of {total} components
      </span>
    </Badge>
  );
}

const CLEAR_SEARCH = "Clear search";

/** A plain ×, alone at the end of the field, only while there is text. */
function ClearSearchButton({ onClear }: { onClear: () => void }) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={CLEAR_SEARCH}
              className="shrink-0 text-muted-foreground"
              // A click keeps the focus in the field, so typing goes on at once.
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onClick={onClear}
              onKeyDown={keepReturnFromTheList}
            />
          }
        >
          <X aria-hidden />
        </TooltipTrigger>
        {/* Below, because above it would cover the × that closes the palette. */}
        <TooltipContent side="bottom">{CLEAR_SEARCH}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/**
 * `cmdk` 1.1.1 draws its empty message as `role="presentation"` inside the `role="listbox"`, and a
 * listbox with no option fails axe (`aria-required-children`). A disabled option holds the message
 * instead, so the list is never empty and the search field still names no row.
 */
function EmptyListOption({ children }: { children: ReactNode }) {
  const isEmpty = useCommandState((state) => state.filtered.count === 0);
  if (!isEmpty) return null;

  return (
    <div
      role="option"
      aria-disabled="true"
      aria-selected="false"
      className="py-6 text-center text-sm"
    >
      {children}
    </div>
  );
}

/**
 * `cmdk` 1.1.1 marks the highlighted row from inside the layout pass, after the rows first mount,
 * after a search, and after the scope replaces every row. It reads the highlighted row from the DOM
 * too early, so `aria-activedescendant` is empty when the palette opens and names a row that is
 * gone after a change of rows. 1.1.1 is the latest release. This follows the rows in the DOM, and
 * copies the id of the row marked `aria-selected` as soon as the mark moves, before the next paint.
 */
function KeepActiveDescendantCurrent() {
  const anchor = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const root = anchor.current?.closest("[cmdk-root]");
    if (!root) return;

    const copyHighlightedRowId = () => {
      const highlightedRow = root.querySelector('[cmdk-item][aria-selected="true"]');
      for (const element of root.querySelectorAll("[cmdk-input], [cmdk-list]")) {
        if (highlightedRow) element.setAttribute("aria-activedescendant", highlightedRow.id);
        else element.removeAttribute("aria-activedescendant");
      }
    };

    copyHighlightedRowId();
    const observer = new MutationObserver(copyHighlightedRowId);
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-selected"],
    });
    return () => {
      observer.disconnect();
    };
  }, []);

  return <span ref={anchor} hidden />;
}
