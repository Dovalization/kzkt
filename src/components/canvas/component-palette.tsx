"use client";

import { useRef, useState } from "react";
import { useSyncExternalStore } from "react";

import { Star } from "lucide-react";

import { selectNodes } from "@/board/store";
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
  starredServerSnapshot,
  starredSnapshot,
  subscribeToStarred,
  toggleStar,
} from "./component-preferences";
import { useDesignStore } from "./design-provider";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { PaletteBrief } from "./palette-brief";
import { components } from "./registry";

import type { ComponentDefinition } from "kzkt/registry/component";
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
 * **Summoned, not docked.** It was a panel pinned to the board's corner first,
 * and a catalogue that is always up is a catalogue permanently covering part of
 * the thing it adds to. A node lands at the CAMERA FOCUS — the world point under
 * the middle of the viewport — so it arrives where the reader is already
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

const STARRED = "Starred";

/**
 * What a row is called in `cmdk`'s own index.
 *
 * The name, so typing "sql" finds the SQL Store rather than matching an id
 * nobody sees; the category rides along, so "storage" finds all of them. Unique
 * per row, which `cmdk` needs — it keys both the highlight and its mounted-item
 * registry by value.
 */
const rowValue = (component: ComponentDefinition): string =>
  `${component.name} ${component.category}`;

/** Registry order within a category, categories in first-seen order. */
const byCategory = (list: ComponentDefinition[]): [string, ComponentDefinition[]][] => {
  const grouped = new Map<string, ComponentDefinition[]>();

  for (const component of list) {
    const existing = grouped.get(component.category);
    if (existing) existing.push(component);
    else grouped.set(component.category, [component]);
  }

  return [...grouped];
};

export function ComponentPalette() {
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
      className="w-[28rem]"
      // The board is the thing being added to, so it stays legible: no dim and
      // no blur, just a surface over it. `bg-transparent` rather than no
      // overlay at all — the backdrop is what a click outside lands on.
      overlayClassName="bg-transparent supports-backdrop-filter:backdrop-blur-none"
    >
      <PaletteBody />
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
function PaletteBody() {
  const design = useDesignStore();
  const interaction = useInteractionStore();
  const listRef = useRef<HTMLDivElement>(null);
  const [isScoped, setScoped] = useState(false);
  // Sticky once asked for: somebody comparing three stores asks once, not once
  // per store. It resets with the dialog, like the scope and the search.
  const [isBriefExpanded, setBriefExpanded] = useState(false);
  // Controlled only so Backspace can tell an empty field from a typed one.
  // `cmdk` filters on this value either way.
  const [search, setSearch] = useState("");

  // `localStorage` is an external system, so this is the primitive for reading
  // one: no effect, no hydration mismatch, and a second tab's star arrives here
  // rather than sitting stale. See `component-preferences.ts`.
  const starred = useSyncExternalStore(subscribeToStarred, starredSnapshot, starredServerSnapshot);

  const all = [...components.values()];
  const starredComponents = all.filter((component) => starred.has(component.id));
  /*
   * Either the whole catalogue by category, or the scope — never both.
   *
   * A Starred GROUP pinned above the categories was the first shape, and it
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

  const groups: [string, ComponentDefinition[]][] = isScoped
    ? [[STARRED, starredComponents]]
    : byCategory(all);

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
   * `⌥⏎` opens the brief at the foot of the dialog and closes it again — the
   * third thing done to the highlighted ROW, so it is the third spelling of the
   * key that acts on one. Windows spells Properties `Alt+Enter` for the same
   * reason. Like `⇧⏎` it has to stop propagating, since `cmdk` reads a bare
   * `Enter` off its root without checking any modifier.
   *
   * `⌥S` shows only the starred. A modifier because the field owns every
   * unmodified character: a bare S is somebody typing "sql", not a shortcut.
   *
   * `Backspace` leaves the scope, but only on an EMPTY field — inside a search
   * it is an ordinary Backspace, so correcting a typo never drops the scope.
   */
  const onFieldKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && event.altKey) {
      event.preventDefault();
      event.stopPropagation();
      setBriefExpanded(!isBriefExpanded);
      return;
    }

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
   * Choosing a row places the component and dismisses.
   *
   * Selected on arrival, which opens the inspector on it. A node that lands
   * with no name, no replica count and nothing selected is a card somebody has
   * to go and find before they can say anything about it.
   */
  const place = (component: ComponentDefinition) => {
    const { camera, setSelection, setPaletteOpen } = interaction.getState();
    const nodeId = crypto.randomUUID();

    design.getState().dispatch(
      {
        op: "addNode",
        node: { id: nodeId, component: component.id, replicas: 1 },
        layout: { x: camera.focusX, y: camera.focusY },
      },
      `added ${component.name}`,
    );
    setSelection(selectNodes([nodeId]));
    setPaletteOpen(false);
  };

  return (
    <Command
      // `loop` so the arrow keys wrap rather than stopping dead at either end
      // of a short filtered list.
      loop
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
      // strip, never the outline the reader is aiming inside.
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
          placeholder={isScoped ? "Search starred" : "Search components"}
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
          aria-label="Show starred only"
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

      <CommandList ref={listRef} className="max-h-none min-h-0 flex-1">
        <CommandEmpty>
          {isScoped && starredComponents.length === 0
            ? "Nothing starred yet. ⇧⏎ on a component stars it."
            : "No component matches."}
        </CommandEmpty>

        {groups.map(([heading, list]) => (
          <CommandGroup key={heading} heading={heading}>
            {list.map((component) => (
              <CommandItem
                key={`${heading}:${component.id}`}
                value={rowValue(component)}
                // What Q reads back off the row under the pointer.
                data-component={component.id}
                // What the star says visually. A screen reader gets it here
                // rather than from the mark, since the mark is decoration.
                aria-label={
                  starred.has(component.id) ? `${component.name}, starred` : component.name
                }
                onSelect={() => {
                  place(component);
                }}
              >
                <span className="min-w-0 flex-1 truncate">{component.name}</span>

                {/*
                  A MARK, never a control — an `<svg>` inside a `role="option"`
                  is legal where a button is not, which is the whole reason this
                  is drawn rather than pressed. It answers "is this one starred"
                  from inside a category, where the ⌥S list is somewhere the
                  reader is not looking.

                  Outlined and grey rather than the toggle's filled amber:
                  nineteen rows with a bright mark on some of them is a list
                  that looks like it is reporting a problem. The control that
                  CHANGES what is listed pops; the marks it leaves behind are
                  drawn the way a hairline is.
                */}
                {starred.has(component.id) && (
                  <Star aria-hidden className="size-3.5 text-muted-foreground" />
                )}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>

      <PaletteBrief byValue={byValue} isExpanded={isBriefExpanded} />

      {/* `-mx-1 -mb-1` past `Command`'s own padding, so the bar meets the
          panel on all three of its edges — bleeding sideways while stopping
          four pixels short of the bottom is the shape of an accident. Its own
          `py-2` is what keeps the keys off the edge, and `px-4` puts them in
          the same column as the row text above. */}
      <p className="-mx-1 -mb-1 flex shrink-0 items-center gap-1.5 border-t border-border px-4 py-2 text-sm text-muted-foreground">
        <Kbd>⏎</Kbd> place <Kbd>⇧⏎</Kbd> star <Kbd>⌥⏎</Kbd> brief <Kbd>⌥S</Kbd>{" "}
        {STARRED.toLowerCase()}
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
