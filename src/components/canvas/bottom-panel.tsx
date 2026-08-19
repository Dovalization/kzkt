"use client";

import { useState } from "react";

import { ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/shared/utils/cn";

import { HistoryTimeline } from "./history-timeline";

import type { ReactNode } from "react";

/**
 * The strip under the board, with more than one thing in it.
 *
 * The timeline has owned `grid-row: 3` since Phase 4; this is that row given
 * tabs, so the findings can live somewhere with the board's full width instead
 * of in a 384px popover hanging off a header button. `docs/MILESTONE-18.md` has
 * the reasoning and the twelve arrangements that were rejected first — the
 * short version is that nearly every complaint about the findings panel was a
 * consequence of its width rather than of its layout.
 *
 * It does not reverse the decision that moved findings out of the sidebar. That
 * argument was that the sidebar is selection-driven while findings are a claim
 * about the whole design; a bottom panel is also a claim about the whole design.
 */

/** Which tab is showing. Local to the session — see `BottomPanel`. */
type TabId = "issues" | "timeline";

interface TabDefinition {
  id: TabId;
  label: string;
  /** Rendered in the tab as a count. Absent means the tab shows no badge. */
  badge?: number | undefined;
  panel: ReactNode;
}

interface BottomPanelProps {
  /** Rendered in the Issues tab. Threaded rather than imported so a story can drive it. */
  issues?: ReactNode;
  /** How many findings there are — the Issues tab's badge. */
  issueCount?: number | undefined;
}

/**
 * Timeline on arrival, and whatever you picked after that.
 *
 * Two behaviours in one decision, both from `docs/MILESTONE-18.md`'s gate: the
 * first is what the workspace has always done, so opening a design does not
 * suddenly land somewhere new; the second is the ordinary courtesy of a tab
 * strip. What it deliberately does NOT do is move on its own when a rule fires
 * — the badge changes and nothing else, because `docs/DESIGN.md`'s "advisory
 * must not nag" is easiest to violate exactly here.
 *
 * Session-only, and not persisted. Which tab you were on is not worth a write,
 * and reloading into the arrival state is the more predictable of the two.
 */
interface TabButtonProps {
  tab: TabDefinition;
  isActive: boolean;
  onSelect: () => void;
}

export function BottomPanel({ issues, issueCount }: BottomPanelProps) {
  const [activeId, setActiveId] = useState<TabId>("timeline");
  const [isCollapsed, setIsCollapsed] = useState(false);

  // Picking a tab also opens the panel: pressing one while collapsed and
  // getting nothing back reads as a dead control.
  const select = (id: TabId) => {
    setActiveId(id);
    setIsCollapsed(false);
  };

  const toggleCollapsed = () => {
    setIsCollapsed(!isCollapsed);
  };

  const tabs: TabDefinition[] = [
    { id: "issues", label: "Issues", badge: issueCount, panel: issues },
    { id: "timeline", label: "Timeline", panel: <HistoryTimeline /> },
  ];

  const active = tabs.find((tab) => tab.id === activeId) ?? tabs[1];

  return (
    <section
      className="bottom-panel flex flex-col border-t border-border bg-card"
      aria-label="Issues and timeline"
    >
      <div className="flex items-stretch border-b border-border" role="tablist">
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
      */}
      {!isCollapsed && <div className="min-h-0 overflow-y-auto">{active?.panel}</div>}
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
 * purpose. `docs/MILESTONE-18.md`.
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
