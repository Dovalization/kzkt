"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";

import { ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/shared/utils/cn";

import { setBottomPanelOpen, useIsBottomPanelOpen } from "./board-preferences";
import { useRepositoryBinding } from "./design-provider";
import { useFindings } from "./findings-provider";
import { HistoryPanel } from "./history-panel";
import { IssuesPanel } from "./issues-panel";

import type { ReactNode } from "react";

/**
 * The strip under the board, with more than one thing in it: the findings, and the history of the design.
 * A bottom panel is a claim about the whole design, as the findings are.
 */

type TabId = "issues" | "history";

interface TabButtonProps {
  tab: TabDefinition;
  isActive: boolean;
  onSelect: () => void;
}

interface BottomPanelProviderProps {
  children: ReactNode;
}

interface BottomPanelState {
  activeId: TabId;
  /** Pick a tab, opening the panel if it was collapsed. */
  select: (id: TabId) => void;
  isCollapsed: boolean;
  /** How much of the foot of the board the panel covers, in screen pixels. */
  panelHeight: number;
  setPanelHeight: (height: number) => void;
}

const BottomPanelContext = createContext<BottomPanelState | null>(null);

/**
 * Which tab the panel is on, and how to change it.
 *
 * Lifted out of the panel because the status bar's issue count is the same
 * control an editor puts in the same place: pressing it opens Issues. Without
 * this the count would be a number that looks pressable and is not, which is
 * worse than no count.
 *
 * The state stays session-only and unpersisted, exactly as it was — this moves
 * WHERE it lives, not how long it lasts.
 */
export function useBottomPanel(): BottomPanelState {
  const state = useContext(BottomPanelContext);
  if (!state) throw new Error("useBottomPanel must be called inside <BottomPanelProvider>");
  return state;
}

export function BottomPanelProvider({ children }: BottomPanelProviderProps) {
  const [activeId, setActiveId] = useState<TabId>("issues");
  // Remembered rather than local: collapsing this to see the board did not mean
  // "until I refresh". See `board-preferences.ts`.
  const isCollapsed = !useIsBottomPanelOpen();
  const [panelHeight, setPanelHeight] = useState(0);

  const value = useMemo<BottomPanelState & { toggleCollapsed: () => void }>(
    () => ({
      activeId,
      isCollapsed,
      // Picking a tab also opens the panel: pressing one while collapsed and
      // getting nothing back reads as a dead control.
      select: (id: TabId) => {
        setActiveId(id);
        setBottomPanelOpen(true);
      },
      toggleCollapsed: () => {
        setBottomPanelOpen(isCollapsed);
      },
      panelHeight,
      setPanelHeight,
    }),
    [activeId, isCollapsed, panelHeight],
  );

  return <BottomPanelContext value={value}>{children}</BottomPanelContext>;
}

/** The panel's own slice, which is the tab state plus whether it is open. */
const usePanelShell = () => useBottomPanel() as BottomPanelState & { toggleCollapsed: () => void };

interface TabDefinition {
  id: TabId;
  label: string;
  /** Rendered in the tab as a count. Absent means the tab shows no badge. */
  badge?: number | undefined;
  panel: ReactNode;
}

/**
 * Issues on arrival, and whatever you picked after that. It does not move on its own when a rule fires:
 * the badge changes and nothing else (ADR-033). Session-only, and not persisted.
 */
export function BottomPanel() {
  const findings = useFindings();
  const { activeId, select, isCollapsed, toggleCollapsed, setPanelHeight } = usePanelShell();
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    const watchPanel = new ResizeObserver(() => {
      setPanelHeight(panel.offsetHeight);
    });
    watchPanel.observe(panel);

    return () => {
      watchPanel.disconnect();
    };
  }, [setPanelHeight]);
  const repository = useRepositoryBinding();

  const tabs: TabDefinition[] = [
    { id: "issues", label: "Issues", badge: findings.length, panel: <IssuesPanel /> },
    ...(repository === null
      ? []
      : ([{ id: "history", label: "History", panel: <HistoryPanel /> }] as const)),
  ];

  // `tabs[0]` is Issues, which is the one tab every document has: a scenario
  // has no repository, so History is absent for it. The
  // fallback was `tabs[1]` while that was the Timeline and every document had
  // one.
  const active = tabs.find((tab) => tab.id === activeId) ?? tabs[0];

  return (
    <section
      ref={panelRef}
      className="bottom-panel flex flex-col border-t border-border bg-card"
      aria-label="Issues and history"
    >
      {/*
        The tab strip and the tablist are not the same element.

        `role="tablist"` may contain nothing but tabs, and the collapse control
        sat inside it — a violation nothing had caught, because no story mounted
        this panel until the status bar's did. The strip is the row; the tablist
        is the tabs within it. Phase 33
      */}
      <div className="flex items-stretch border-b border-border">
        <div className="flex items-stretch" role="tablist">
          {tabs.map((tab) => (
            <TabButton
              key={tab.id}
              tab={tab}
              isActive={tab.id === activeId}
              onSelect={() => {
                select(tab.id);
              }}
            />
          ))}
        </div>

        {/*
          Chrome for the container rather than content, which is the one thing
          in this panel that belongs at the far edge — the same reason a
          window's controls sit there.

          Collapse, and no close. Hiding the panel outright needs a way back,
          and the header has no room for one it does not already have; a control
          that strands you is worse than one fewer control.
        */}
        <span className="ml-auto flex items-center gap-0.5 pr-1.5">
          <Button
            variant="ghost"
            size="icon-xs"
            aria-expanded={!isCollapsed}
            aria-label={isCollapsed ? "Expand the panel" : "Collapse the panel"}
            onClick={toggleCollapsed}
          >
            <ChevronDown
              aria-hidden
              className={cn("transition-transform", isCollapsed && "rotate-180")}
            />
          </Button>
        </span>
      </div>

      {/*
        `min-h-0` is what lets this shrink under its content rather than growing
        the row — the same reason the inspector's scroll region carries it. The
        board is what gives way when this is tall, and it cannot if the panel
        refuses to be smaller than what is in it.

        Issues is capped at one height and scrolls its list past it. The panel
        overlays the foot of the board, so a height that grew with every finding
        covered more of the board each time a rule fired.
      */}
      {!isCollapsed && (
        <div
          className={cn(
            "scroll-cue min-h-0 overflow-y-auto",
            active?.id === "issues" && "max-h-28",
          )}
        >
          {active?.panel}
        </div>
      )}
    </section>
  );
}

function TabButton({ tab, isActive, onSelect }: TabButtonProps) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={isActive}
      onClick={onSelect}
      className={cn(
        "focus-ring flex items-center gap-2 border-b-2 border-transparent px-3 py-2 text-sm tracking-wide uppercase transition-colors focus-visible:ring-inset",
        isActive
          ? "border-b-primary text-foreground"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {tab.label}
      {tab.badge !== undefined && tab.badge > 0 && (
        <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1.5 font-mono text-2xs text-muted-foreground">
          {tab.badge}
        </span>
      )}
    </button>
  );
}
