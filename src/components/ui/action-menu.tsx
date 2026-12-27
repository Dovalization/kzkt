"use client";

import { Fragment, useId } from "react";

import { ContextMenu as ContextMenuPrimitive } from "@base-ui/react/context-menu";
import { Menu as MenuPrimitive } from "@base-ui/react/menu";

import {
  EntryText,
  MENU_ENTRY_CLASS,
  MENU_LIST_CLASS,
  MENU_POPUP_CLASS,
  MENU_SEPARATOR_CLASS,
  MenuHeading,
  MenuNote,
  useLastInput,
} from "@/components/ui/menu-entry";
import { MenuKeys } from "@/components/ui/menu-keys";

import type { MenuHeadingText } from "@/components/ui/menu-entry";
import type { LucideIcon } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

export interface ActionEntry {
  name: string;
  /** What the action does, where its name does not say it. */
  line?: string;
  /** Give every entry of a menu an icon, or none. */
  icon?: LucideIcon;
  /** The keys as drawn, and as `aria-keyshortcuts` says them. */
  keys?: { shown: readonly string[]; aria: string };
  /** A short fact about what the action changes, at the right: "2 bends". */
  detail?: string;
  disabled?: boolean;
  /** An entry that goes somewhere, such as a `Link`. */
  render?: ReactElement;
  onSelect?: () => void;
}

interface ActionMenuContentProps {
  /** Groups of actions, with a line between two groups. */
  groups: readonly (readonly ActionEntry[])[];
  /** The one action that deletes or cannot be undone. It comes last, behind a line, in red. */
  destructive?: ActionEntry | undefined;
  heading?: MenuHeadingText | undefined;
  note?: string | undefined;
}

interface ActionPopupProps {
  /** Where the focus goes when the menu closes, where that is not its trigger. */
  finalFocus?: MenuPrimitive.Popup.Props["finalFocus"];
}

interface ActionMenuProps extends ActionMenuContentProps, ActionPopupProps {
  /** The button that opens the menu. */
  trigger: ReactElement;
  /** `end` for a trigger at the right end of a bar. */
  align?: "start" | "end";
}

interface ActionContextMenuProps extends ActionMenuContentProps, ActionPopupProps {
  /** The element of the area that opens the menu on a right click. */
  trigger: ReactElement;
  children: ReactNode;
  onOpenChange?: (open: boolean) => void;
}

function Entry({ entry, variant }: { entry: ActionEntry; variant: "default" | "destructive" }) {
  const lineId = useId();
  const Icon = entry.icon;
  const hasLine = entry.line !== undefined;

  return (
    <MenuPrimitive.Item
      data-variant={variant}
      disabled={entry.disabled ?? false}
      className={MENU_ENTRY_CLASS}
      {...(entry.render !== undefined && { render: entry.render })}
      {...(entry.onSelect !== undefined && { onClick: entry.onSelect })}
      {...(entry.keys !== undefined && { "aria-keyshortcuts": entry.keys.aria })}
      {...(hasLine && { "aria-label": entry.name, "aria-describedby": lineId })}
    >
      {Icon !== undefined && <Icon aria-hidden />}
      <EntryText name={entry.name} line={entry.line} lineId={lineId} />
      {entry.detail !== undefined && (
        <span className="ml-auto pl-5 text-xs text-muted-foreground">{entry.detail}</span>
      )}
      {entry.keys !== undefined && <MenuKeys keys={entry.keys.shown} />}
    </MenuPrimitive.Item>
  );
}

function ActionMenuContent({
  groups,
  destructive,
  heading,
  note,
  noteId,
}: ActionMenuContentProps & { noteId: string }) {
  const lastInput = useLastInput();

  return (
    <div className={MENU_LIST_CLASS} {...lastInput}>
      {heading !== undefined && (
        <>
          <MenuHeading {...heading} />
          <MenuPrimitive.Separator className={MENU_SEPARATOR_CLASS} />
        </>
      )}
      {groups.map((group, index) => {
        const groupKey = group.map((entry) => entry.name).join();
        return (
          <Fragment key={groupKey}>
            {index > 0 && <MenuPrimitive.Separator className={MENU_SEPARATOR_CLASS} />}
            {group.map((entry) => (
              <Entry key={entry.name} entry={entry} variant="default" />
            ))}
          </Fragment>
        );
      })}
      {destructive !== undefined && (
        <>
          <MenuPrimitive.Separator className={MENU_SEPARATOR_CLASS} />
          <Entry entry={destructive} variant="destructive" />
        </>
      )}
      {note !== undefined && (
        <>
          <MenuPrimitive.Separator className={MENU_SEPARATOR_CLASS} />
          <MenuNote id={noteId}>{note}</MenuNote>
        </>
      )}
    </div>
  );
}

/** Actions, from a button. Every menu that does something is this one or the next. */
export function ActionMenu({ trigger, align = "start", finalFocus, ...content }: ActionMenuProps) {
  const noteId = useId();
  const describedBy = content.note === undefined ? undefined : noteId;

  return (
    <MenuPrimitive.Root>
      <MenuPrimitive.Trigger render={trigger} />
      <MenuPrimitive.Portal>
        <MenuPrimitive.Positioner
          side="bottom"
          align={align}
          sideOffset={4}
          className="isolate z-50 outline-none"
        >
          <MenuPrimitive.Popup
            className={MENU_POPUP_CLASS}
            aria-describedby={describedBy}
            {...(finalFocus !== undefined && { finalFocus })}
          >
            <ActionMenuContent {...content} noteId={noteId} />
          </MenuPrimitive.Popup>
        </MenuPrimitive.Positioner>
      </MenuPrimitive.Portal>
    </MenuPrimitive.Root>
  );
}

/** Actions, from a right click on an area. */
export function ActionContextMenu({
  trigger,
  children,
  onOpenChange,
  finalFocus,
  ...content
}: ActionContextMenuProps) {
  const noteId = useId();
  const describedBy = content.note === undefined ? undefined : noteId;

  return (
    <ContextMenuPrimitive.Root {...(onOpenChange !== undefined && { onOpenChange })}>
      <ContextMenuPrimitive.Trigger render={trigger}>{children}</ContextMenuPrimitive.Trigger>
      <ContextMenuPrimitive.Portal>
        <ContextMenuPrimitive.Positioner className="isolate z-50 outline-none">
          <ContextMenuPrimitive.Popup
            className={MENU_POPUP_CLASS}
            aria-describedby={describedBy}
            {...(finalFocus !== undefined && { finalFocus })}
          >
            <ActionMenuContent {...content} noteId={noteId} />
          </ContextMenuPrimitive.Popup>
        </ContextMenuPrimitive.Positioner>
      </ContextMenuPrimitive.Portal>
    </ContextMenuPrimitive.Root>
  );
}
