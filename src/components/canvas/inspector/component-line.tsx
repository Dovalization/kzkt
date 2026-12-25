"use client";

import { useEffect, useId, useRef, useState } from "react";

import { TYPE_ICON } from "@/components/ui/icons";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { typeIconName } from "@/shared/lib/component-icons";

import {
  focusAfter,
  HOVER_OPEN_DELAY_MS,
  openListeners,
  placeBesideTheInspector,
  TABBABLE,
} from "./beside-the-inspector";
import { ComponentPanel } from "./component-panel";
import { useWayToThePanel } from "./use-way-to-the-panel";

import type { PanelPlace } from "./beside-the-inspector";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { FocusEvent, KeyboardEvent, ReactNode } from "react";

interface ComponentLineProps {
  component: ComponentDefinition;
  /** A tag after the component's name, as the mark of a guessed component. */
  tag?: ReactNode;
  /** What stands at the right end of the line. It is cut before the component's name is. */
  end?: ReactNode;
}

/**
 * The line under a node's name: the component it is, which opens the component's panel beside the
 * inspector. A focus opens it at once, and a pointer that rests on the name opens it after a
 * moment. Tab goes through the panel and then on past the name, and Escape returns to the name.
 */
export function ComponentLine({ component, tag, end }: ComponentLineProps) {
  const lineId = useId();
  const lineRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const isPressedRef = useRef(false);
  const isFocusByPressRef = useRef(false);
  const [isOpen, setOpen] = useState(false);
  const [placement, setPlacement] = useState<PanelPlace | undefined>(undefined);
  const Icon = TYPE_ICON[typeIconName(component)];

  useEffect(() => {
    const handleOtherOpen = (openerId: string): void => {
      if (openerId !== lineId) setOpen(false);
    };
    openListeners.add(handleOtherOpen);
    return () => {
      openListeners.delete(handleOtherOpen);
      window.clearTimeout(timerRef.current);
    };
  }, [lineId]);

  const open = (): void => {
    window.clearTimeout(timerRef.current);
    openListeners.forEach((listener) => {
      listener(lineId);
    });
    setPlacement(placeBesideTheInspector(triggerRef.current));
    setOpen(true);
  };

  const openForFocus = (): void => {
    isFocusByPressRef.current = isPressedRef.current;
    isPressedRef.current = false;
    open();
  };

  const schedule = (action: () => void, delayMs: number): void => {
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(action, delayMs);
  };

  const isInside = (node: unknown): boolean =>
    node instanceof Node &&
    (triggerRef.current?.contains(node) === true || panelRef.current?.contains(node) === true);

  // A press neither keeps the panel nor closes it: the button that a press focused lets the panel go
  // with the pointer, and one the keyboard focused keeps it.
  const handlePointerAway = (): void => {
    const focused = document.activeElement;
    const isFocusInPanel = panelRef.current?.contains(focused) === true;
    const isTriggerKept = focused === triggerRef.current && !isFocusByPressRef.current;
    if (!isFocusInPanel && !isTriggerKept) setOpen(false);
  };

  const leaveTowardThePanel = useWayToThePanel({
    getTrigger: () => triggerRef.current,
    getPanel: () => panelRef.current,
    onAway: handlePointerAway,
  });

  // Every move starts the wait again, so the panel opens once the pointer rests on the name.
  const handleTriggerMove = (): void => {
    if (!isOpen) schedule(open, HOVER_OPEN_DELAY_MS);
  };

  const handleTriggerLeave = (): void => {
    window.clearTimeout(timerRef.current);
    if (isOpen) leaveTowardThePanel();
  };

  const handleBlur = (event: FocusEvent<HTMLElement>): void => {
    if (!isInside(event.relatedTarget)) setOpen(false);
  };

  const handleTriggerKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === "Escape" && isOpen) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      return;
    }
    const first = panelRef.current?.querySelector<HTMLElement>(TABBABLE);
    const isTabIntoPanel = event.key === "Tab" && !event.shiftKey && isOpen;
    if (!isTabIntoPanel || !first) return;

    event.preventDefault();
    first.focus();
  };

  // The panel is portalled, so the browser's own Tab order would leave it at the end of the page.
  const handlePanelKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const trigger = triggerRef.current;
    const panel = panelRef.current;
    if (!trigger || !panel) return;

    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      trigger.focus();
      return;
    }
    if (event.key !== "Tab") return;

    event.preventDefault();
    const tabbables = [...panel.querySelectorAll<HTMLElement>(TABBABLE)];
    const index = tabbables.findIndex((element) => element === document.activeElement);
    const next = tabbables[event.shiftKey ? index - 1 : index + 1];
    if (next) {
      next.focus();
      return;
    }
    if (event.shiftKey) {
      trigger.focus();
      return;
    }
    focusAfter(trigger, panel);
  };

  return (
    <div ref={lineRef} className="flex min-w-0 flex-1 items-center gap-2">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        className="inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-foreground focus-ring"
        onClick={open}
        onPointerDown={() => {
          isPressedRef.current = true;
        }}
        onFocus={openForFocus}
        onBlur={handleBlur}
        onKeyDown={handleTriggerKey}
        onPointerMove={handleTriggerMove}
        onPointerLeave={handleTriggerLeave}
      >
        <Icon aria-hidden className="size-4 shrink-0 text-primary" />
        <span>{component.title}</span>
      </button>
      {tag}
      {end !== undefined && <div className="flex min-w-0 flex-1 justify-end">{end}</div>}
      <Popover open={isOpen}>
        <PopoverContent
          ref={panelRef}
          {...placement}
          initialFocus={false}
          finalFocus={false}
          aria-label={component.title}
          className="w-96 gap-0 overflow-hidden p-0 ring-border"
          onPointerEnter={() => {
            window.clearTimeout(timerRef.current);
          }}
          onPointerLeave={leaveTowardThePanel}
          onKeyDown={handlePanelKey}
          onBlur={handleBlur}
        >
          <ComponentPanel component={component} place="header" />
        </PopoverContent>
      </Popover>
    </div>
  );
}
