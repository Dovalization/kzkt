"use client";

import { useEffect, useId, useRef, useState } from "react";

import { TYPE_ICON } from "@/components/ui/icons";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { typeIconName } from "@/shared/lib/component-icons";

import {
  BESIDE_THE_INSPECTOR,
  focusAfter,
  HOVER_CLOSE_DELAY_MS,
  HOVER_OPEN_DELAY_MS,
  openListeners,
  TABBABLE,
} from "./beside-the-inspector";
import { ComponentPanel } from "./component-panel";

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
  const [isOpen, setOpen] = useState(false);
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
    setOpen(true);
  };

  const schedule = (action: () => void, delayMs: number): void => {
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(action, delayMs);
  };

  const isInside = (node: unknown): boolean =>
    node instanceof Node &&
    (triggerRef.current?.contains(node) === true || panelRef.current?.contains(node) === true);

  const handlePointerAway = (): void => {
    if (!isInside(document.activeElement)) setOpen(false);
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
        onFocus={open}
        onBlur={handleBlur}
        onKeyDown={handleTriggerKey}
        onPointerEnter={() => {
          schedule(open, HOVER_OPEN_DELAY_MS);
        }}
        onPointerLeave={() => {
          schedule(handlePointerAway, HOVER_CLOSE_DELAY_MS);
        }}
      >
        <Icon aria-hidden className="size-4 shrink-0 text-primary" />
        <span className="underline decoration-muted-foreground decoration-dotted underline-offset-4">
          {component.title}
        </span>
      </button>
      {tag}
      {end !== undefined && <div className="flex min-w-0 flex-1 justify-end">{end}</div>}
      <Popover open={isOpen}>
        <PopoverContent
          ref={panelRef}
          anchor={lineRef}
          {...BESIDE_THE_INSPECTOR}
          align="start"
          initialFocus={false}
          finalFocus={false}
          aria-label={component.title}
          className="w-96 gap-0 overflow-hidden p-0 ring-border"
          onPointerEnter={() => {
            window.clearTimeout(timerRef.current);
          }}
          onPointerLeave={() => {
            schedule(handlePointerAway, HOVER_CLOSE_DELAY_MS);
          }}
          onKeyDown={handlePanelKey}
          onBlur={handleBlur}
        >
          <ComponentPanel component={component} place="header" />
        </PopoverContent>
      </Popover>
    </div>
  );
}
