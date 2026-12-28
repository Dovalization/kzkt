"use client";

import { useId } from "react";

import { Select as SelectPrimitive } from "@base-ui/react/select";

import {
  CURRENT_CHOICE,
  EntryText,
  MENU_ENTRY_CLASS,
  MENU_LIST_CLASS,
  MENU_POPUP_CLASS,
  MENU_SEPARATOR_CLASS,
  MenuNote,
  useLastInput,
} from "@/components/ui/menu-entry";
import { cn } from "@/shared/utils/cn";

import type { ReactNode } from "react";

export interface ChooseEntry<Value extends string> {
  value: Value;
  name: string;
  /** What the entry does, where its name does not say it. One line, never a caveat. */
  line?: string;
  disabled?: boolean;
}

interface ChooseMenuProps<Value extends string> {
  /** `null` until something is chosen: the trigger then shows its placeholder. */
  value: Value | null;
  entries: readonly ChooseEntry<Value>[];
  onValueChange: (value: Value) => void;
  /** The trigger: a `SelectTrigger`, or a part made from one, that holds a `SelectValue`. */
  children: ReactNode;
  /** What the model does not count for some of the entries. */
  note?: string;
  disabled?: boolean;
}

function ChooseList({
  describedBy,
  children,
}: {
  describedBy: string | undefined;
  children: ReactNode;
}) {
  const lastInput = useLastInput();
  return (
    <SelectPrimitive.List className={MENU_LIST_CLASS} aria-describedby={describedBy} {...lastInput}>
      {children}
    </SelectPrimitive.List>
  );
}

/** A trigger with no look of its own, for a menu that opens from a chip. */
export const ChooseTrigger = SelectPrimitive.Trigger;

/** One of several. Every menu that chooses a value is this one. */
export function ChooseMenu<Value extends string>({
  value,
  entries,
  onValueChange,
  children,
  note,
  disabled = false,
}: ChooseMenuProps<Value>) {
  const listId = useId();
  const noteId = `${listId}-note`;
  const names = Object.fromEntries(entries.map((entry) => [entry.value, entry.name]));

  const handleValueChange = (next: unknown): void => {
    const entry = entries.find((each) => each.value === next);
    if (entry !== undefined && entry.value !== value) onValueChange(entry.value);
  };

  return (
    <SelectPrimitive.Root
      items={names}
      value={value}
      disabled={disabled}
      onValueChange={handleValueChange}
    >
      {children}
      <SelectPrimitive.Portal>
        <SelectPrimitive.Positioner
          side="bottom"
          align="start"
          sideOffset={4}
          alignItemWithTrigger={false}
          className="isolate z-50"
        >
          <SelectPrimitive.Popup className={MENU_POPUP_CLASS}>
            <ChooseList describedBy={note === undefined ? undefined : noteId}>
              {entries.map((entry) => {
                const lineId = entry.line === undefined ? undefined : `${listId}-${entry.value}`;
                return (
                  <SelectPrimitive.Item
                    key={entry.value}
                    value={entry.value}
                    label={entry.name}
                    disabled={entry.disabled ?? false}
                    aria-label={entry.name}
                    {...(lineId !== undefined && { "aria-describedby": lineId })}
                    className={cn(MENU_ENTRY_CLASS, CURRENT_CHOICE.entry)}
                  >
                    <EntryText
                      name={entry.name}
                      line={entry.line}
                      lineId={lineId}
                      renderName={(name) => (
                        <SelectPrimitive.ItemText render={<span />}>
                          {name}
                        </SelectPrimitive.ItemText>
                      )}
                    />
                  </SelectPrimitive.Item>
                );
              })}
            </ChooseList>
            {note !== undefined && (
              <>
                <div role="presentation" className={MENU_SEPARATOR_CLASS} />
                <MenuNote id={noteId}>{note}</MenuNote>
              </>
            )}
          </SelectPrimitive.Popup>
        </SelectPrimitive.Positioner>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
