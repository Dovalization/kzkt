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
 * The strip under the board, with more than one thing in it.
 *
 * The timeline has owned `grid-row: 3` since Phase 4; this is that row given
 * tabs, so the findings can live somewhere with the board's full width instead
 * of in a 384px popover hanging off a header button. Phase 18 has
 * the reasoning and the twelve arrangements that were rejected first — the
 * short version is that nearly every complaint about the findings panel was a
 * consequence of its width rather than of its layout.
 *
 * It does not reverse the decision that moved findings out of the sidebar. That
 * argument was that the sidebar is selection-driven while findings are a claim
 * about the whole design; a bottom panel is also a claim about the whole design.
 */

/**
 * Which tab is showing. Local to the session — see `BottomPanel`.
 *
 * `commits` is present only for a design with a repository, which since Phase 35
 * is every design that is not a scenario. A scenario keeps two.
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
  /*
   * Issues on arrival, and whatever you picked after that.
   *
   * It was the Timeline, which is where the workspace had always opened — and
   * the Timeline is a section of History since Phase 38.5, so the default had
   * to move. Issues rather than History because it is the one tab every
   * document has: a scenario has no repository, so History is absent for it
   * entirely.
   */
  const [activeId, setActiveId] = useState<TabId>("issues");
  // Remembered rather than local: collapsing this to see the board did not mean
  // "until I refresh". See `board-preferences.ts`.
  const isCollapsed = !useIsBottomPanelOpen();
  const [panelHeight, setPanelHeight] = useState(0);

  const value = useMemo<BottomPanelState & { isCollapsed: boolean; toggleCollapsed: () => void }>(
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
const usePanelShell = () =>
  useBottomPanel() as BottomPanelState & { isCollapsed: boolean; toggleCollapsed: () => void };

interface TabDefinition {
  id: TabId;
  label: string;
  /** Rendered in the tab as a count. Absent means the tab shows no badge. */
  badge?: number | undefined;
  panel: ReactNode;
}

/**
 * Issues on arrival, and whatever you picked after that.
 *
 * Two behaviours in one decision, both from Phase 18's gate: the
 * first is what the workspace has always done, so opening a design does not
 * suddenly land somewhere new; the second is the ordinary courtesy of a tab
 * strip. What it deliberately does NOT do is move on its own when a rule fires
 * — the badge changes and nothing else, because ADR-033's "advisory
 * must not nag" is easiest to violate exactly here.
 *
 * Session-only, and not persisted. Which tab you were on is not worth a write,
 * and reloading into the arrival state is the more predictable of the two.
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

  /*
   * **Git names the two states, and the tabs follow it.** Work not committed is
   * in the working tree; work committed is in the log. That is the shape
   * Phase 37's gate settled, and it arrived in two halves:
   * Changes at Phase 38.5, and the Timeline folding into it.
   *
   * **Two, and the second is one story rather than two halves.**
   * Phase 37's gate objected to "a third account of the same
   * thing" and asked for a split on committed versus uncommitted. Building that
   * split raised the question it answers — what IS the difference — and merging
   * turned out to be the stronger version of the same objection: one tab
   * telling one story is fewer accounts than two.
   *
   * **The Timeline went, and so did the fixed side it owned.** Auditing it first made
   * a case for keeping it — it solved every point, and its fixed side was the only way
   * to compare an arbitrary earlier state against the current one. That case
   * was answered by the model rather than by the feature: git is what this tool
   * borrowed, and git has two subjects, a working tree and the commits behind
   * it. An individual keystroke is not one of them, and a surface that made it
   * one was a third account of the same thing after all — which is what the
   * gate said before any of it was built.
   *
   * The commands survive as the undo and redo mechanism (invariant 8). What
   * stopped is showing them. Phase 38.5
   *
   * Issues is the other tab and not a second account: it answers what is WRONG
   * with the design, which is not the question History asks.
   *
   * **No badge on History, and the absence is the point.** It counted
   * uncommitted files while the panel showed them; the working tree moved onto
   * the status bar at Phase 38.5, so a count here would send a user to a
   * panel that has nothing of the sort in it. The number is on the Commit
   * button, beside the thing it is about.
   */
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
        <div className={cn("min-h-0 overflow-y-auto", active?.id === "issues" && "max-h-28")}>
          {active?.panel}
        </div>
      )}
    </section>
  );
}

/**
 * The badge counts FINDINGS, not rows.
 *
 * A finding naming several subjects is filed under each of them, so the group
 * badges below can sum higher than this one. That is not an inconsistency to
 * paper over: this answers "how many things are wrong" and those answer "how
 * many are filed here", and the second question has a different answer on
 * purpose. Phase 18.
 */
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
