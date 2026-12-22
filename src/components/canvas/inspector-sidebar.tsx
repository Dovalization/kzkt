"use client";

import { useState } from "react";

import { SidebarProvider } from "@/components/ui/sidebar";

import { setOpensInspectorOnSelect, useOpensInspectorOnSelect } from "./board-preferences";
import { useHasInspectorSubject } from "./inspector-subject";

import type { CSSProperties, ReactNode } from "react";

/**
 * The slot the inspector occupies, which is wider than the inspector.
 *
 * `--inspector-width` is the app's own token and stays the source of truth for
 * the panel; the extra `1rem` is the `p-2` the floating variant puts around it,
 * counted once for each side. Sizing the slot rather than the panel is what
 * keeps the margin from eating into the fields — 360px is the width the
 * inspector was laid out at, with or without a gap around it.
 */
const SIDEBAR_STYLE = {
  "--sidebar-width": "calc(var(--inspector-width) + 1rem)",
} as CSSProperties;

interface InspectorSidebarProps {
  children: ReactNode;
}

/**
 * The inspector follows the selection — open when there is something to
 * inspect, closed when there is not.
 *
 * **This is what lets the board's opening camera ignore the panel.** A design
 * nobody has clicked has the whole width, so `fitToDesign` frames against what
 * is actually visible rather than budgeting for a quarter of the board that is
 * usually empty.
 *
 * Adjusted during render rather than in an effect, which is React's own
 * "adjust state when something changes" pattern and the one `useTextBuffer`
 * already uses here: an effect would paint the panel once at the old width and
 * then correct it, and mirroring derived state in `useEffect` is what
 * `check-code-style`'s ST002 exists to refuse.
 *
 * Keyed on WHETHER anything is selected rather than on what, so moving between
 * two nodes does not reopen a panel somebody closed on purpose — and
 * `onOpenChange` keeps the toggle in `InspectorToggle` working between changes.
 */
export function InspectorSidebar({ children }: InspectorSidebarProps) {
  const hasSubject = useHasInspectorSubject();
  const [isOpen, setIsOpen] = useState(false);
  const [lastSubject, setLastSubject] = useState(hasSubject);
  // Whether a selection should bring it BACK, which the session already honoured
  // between selections and lost on every reload. See `board-preferences.ts`.
  const opensOnSelect = useOpensInspectorOnSelect();

  if (lastSubject !== hasSubject) {
    setLastSubject(hasSubject);
    setIsOpen(hasSubject && opensOnSelect);
  }

  // With nothing to show, the toggle and ⌘B do nothing.
  const onOpenChange = (open: boolean) => {
    if (!hasSubject) return;
    setIsOpen(open);
    setOpensInspectorOnSelect(open);
  };

  return (
    <SidebarProvider
      open={hasSubject && isOpen}
      onOpenChange={onOpenChange}
      style={SIDEBAR_STYLE}
      className="h-full min-h-0 flex-col"
    >
      {children}
    </SidebarProvider>
  );
}
