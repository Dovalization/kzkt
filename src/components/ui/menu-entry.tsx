"use client";

import { useState } from "react";

import { cn } from "@/shared/utils/cn";

import type { ReactNode } from "react";

/** The popup of every menu: as wide as its content, at least its trigger, at most 18rem. */
export const MENU_POPUP_CLASS =
  "z-50 max-h-(--available-height) w-max max-w-72 min-w-(--anchor-width) origin-(--transform-origin) overflow-x-hidden overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-border outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95";

/** The column inside the popup. The gap keeps a pointed entry's ground apart from the current one's. */
export const MENU_LIST_CLASS = "group/menu flex flex-col gap-0.5 outline-none";

/** The sign of the current choice. Change it here, and only here. */
export const CURRENT_CHOICE = {
  entry:
    "data-selected:bg-accent data-selected:data-highlighted:ring-1 data-selected:data-highlighted:ring-ring data-selected:data-highlighted:ring-inset",
  name: "group-data-selected/entry:text-current-choice",
} as const;

export const MENU_ENTRY_CLASS = cn(
  "group/entry relative flex min-h-8 w-full cursor-default items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm outline-none select-none",
  "has-data-[slot=entry-line]:items-start",
  "data-highlighted:not-data-selected:bg-accent/50",
  "group-data-[input=keyboard]/menu:data-highlighted:ring-1 group-data-[input=keyboard]/menu:data-highlighted:ring-ring group-data-[input=keyboard]/menu:data-highlighted:ring-inset",
  "data-disabled:pointer-events-none data-disabled:opacity-50",
  "data-[variant=destructive]:text-destructive data-[variant=destructive]:data-highlighted:bg-destructive/10",
  "[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground has-data-[slot=entry-line]:[&_svg]:mt-0.5 data-[variant=destructive]:[&_svg]:text-current",
);

export const MENU_SEPARATOR_CLASS = "-mx-1 my-0.5 h-px shrink-0 bg-border";

interface EntryTextProps {
  name: string;
  /** One line under the name. It is the entry's description, so give its id to the entry. */
  line?: string | undefined;
  lineId?: string | undefined;
  /** Wraps the name, for a part that has to know which text is the name. */
  renderName?: ((name: ReactNode) => ReactNode) | undefined;
}

/** The name of an entry, and at most one line under it. */
export function EntryText({ name, line, lineId, renderName }: EntryTextProps) {
  const nameSpan = (
    <span
      data-slot="entry-name"
      className={cn(CURRENT_CHOICE.name, line !== undefined && "font-medium")}
    >
      {name}
    </span>
  );

  return (
    <span className="flex min-w-0 flex-1 flex-col whitespace-normal">
      {renderName ? renderName(nameSpan) : nameSpan}
      {line !== undefined && (
        <span id={lineId} data-slot="entry-line" className="text-xs text-muted-foreground">
          {line}
        </span>
      )}
    </span>
  );
}

/** The last words of a menu, behind a line: what the menu does not do, or does not count. */
export function MenuNote({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="max-w-72 px-2.5 pt-1.5 pb-1 text-xs text-muted-foreground">
      {children}
    </p>
  );
}

/** One line over the entries, for a menu that has to say whose it is. */
/** Who or what a menu is about: a name, and at most one quiet line under it. */
export interface MenuHeadingText {
  name: string;
  line?: string | undefined;
}

export function MenuHeading({ name, line }: MenuHeadingText) {
  return (
    <div className="flex min-w-0 flex-col px-2.5 pt-1.5 pb-1">
      <p className="truncate text-sm font-medium text-foreground">{name}</p>
      {line !== undefined && <p className="truncate text-xs text-muted-foreground">{line}</p>}
    </div>
  );
}

/**
 * Which hand moved last, for the list of a menu: a key, or the pointer. The browser cannot tell,
 * because the menu moves the focus under the pointer too. The list mounts again on each opening.
 */
interface LastInputProps {
  "data-input": "keyboard" | "pointer";
  onKeyDown: () => void;
  onPointerMove: () => void;
}

export function useLastInput(): LastInputProps {
  const [lastInput, setLastInput] = useState<LastInputProps["data-input"]>("keyboard");
  return {
    "data-input": lastInput,
    onKeyDown: () => {
      setLastInput("keyboard");
    },
    onPointerMove: () => {
      setLastInput("pointer");
    },
  };
}
