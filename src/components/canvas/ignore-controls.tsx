"use client";

import { useRef } from "react";

import { REASONS_TO_STAY_ON } from "kzkt/cli/config";
import { getIgnoredTitle, resolveDesignIgnores, takesNoPlace } from "kzkt/cli/design-ignores";
import { getEdgeDisplayName, getNodeDisplayName } from "kzkt/design/display-name";
import { type LucideIcon } from "lucide-react";

import { ActionMenu } from "@/components/ui/action-menu";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { getProposalNoun } from "@/git-provider/propose";
import { cn } from "@/shared/utils/cn";

import { useDesign, useDesignStore, useRepositoryBinding } from "./design-provider";
import { IGNORE_ICON } from "./ignore-icons";
import { ON_THE_ROW } from "./on-the-row";
import { components } from "./registry";
import { useSolveInput } from "./solution-provider";
import { runWithUndoToast } from "./undo-toast";

import type { ActionEntry } from "@/components/ui/action-menu";
import type { Command } from "kzkt/design/history";
import type { Issue, IssueSubject } from "kzkt/simulation/output";

/** The note at the bottom of the menu, in the word of the design's Git provider where it has one. */
const getDesignNote = (gitProvider: string | undefined): string => {
  const noun = getProposalNoun(gitProvider);
  const check = noun === undefined ? "A check of the design" : `The ${noun} check`;
  return `Saved with the design. ${check} does not fail for it.`;
};

/** Where the focus goes after a press that takes the button, or what holds it, off the screen. */
type FocusFinder = () => HTMLElement | null;

interface SwitchIconProps {
  icon: LucideIcon;
  /** The accessible name, which says what the press is about. */
  label: string;
  tip: string;
  onPress: () => void;
  className?: string | undefined;
}

interface StayReasonProps {
  ruleId: string;
}

interface IgnoreIssueTriggerProps {
  issue: Issue;
  /** The node or call that the trigger stands at, where it stands at one. */
  place?: IssueSubject | undefined;
  /** Opens the list of places, where the issue has several and none is named. */
  onChooseSingle?: (() => HTMLElement | null) | undefined;
  /** Closes what holds the trigger, once a rule is switched off. */
  onIgnored?: (() => void) | undefined;
  findFocusAfter: FocusFinder;
  /** A trigger of a row, which shows under the pointer or the keyboard only. */
  isOnTheRow?: boolean;
}

/**
 * Switches a rule off and on again, in the design. A scenario has no switch: what it grades is what
 * a learner would else switch off.
 */
export const useIgnoreSwitch = () => {
  const store = useDesignStore();
  const scenarioId = useDesign((state) => state.design.scenarioId);
  const { workload } = useSolveInput();

  const describePlace = ({ kind, id }: IssueSubject): string => {
    const { design } = store.getState();
    return kind === "edge"
      ? getEdgeDisplayName(id, design, components, workload.requestClasses)
      : getNodeDisplayName(id, design, components);
  };

  const write = (command: Command, label: string, title: string) => {
    runWithUndoToast(
      store,
      () => {
        store.getState().dispatch(command, label);
      },
      { title },
    );
  };

  return {
    canSwitch: scenarioId === undefined,
    describePlace,
    ignore: (ruleId: string, place?: IssueSubject) => {
      const where = place === undefined ? "" : ` for ${describePlace(place)}`;
      const words = `${getIgnoredTitle(ruleId)}${where}`;
      write(
        { op: "setIgnore", rule: ruleId, at: place?.id, isIgnored: true },
        `ignore ${words}`,
        `Ignored ${words}`,
      );
    },
    /** Takes out the entries of the rule, or the one at a place, also under an old id. */
    stopIgnoring: (ruleId: string, placeId?: string) => {
      const commands = (store.getState().design.ignore ?? [])
        .filter(
          (entry) =>
            (placeId === undefined || entry.at === placeId) &&
            resolveDesignIgnores([entry]).entries.some(({ rule }) => rule === ruleId),
        )
        .map((entry) => ({ op: "setIgnore" as const, ...entry, isIgnored: false }));
      const label = `stop ignoring ${getIgnoredTitle(ruleId)}`;
      write({ op: "batch", label, commands }, label, `Stopped ignoring ${getIgnoredTitle(ruleId)}`);
    },
  };
};

/**
 * A switch as an icon, on a row that already says what it is about. Its words are in the tooltip,
 * which a focus opens too, and in the accessible name.
 */
export function SwitchIcon({ icon: Icon, label, tip, onPress, className }: SwitchIconProps) {
  const button = (
    <Button
      variant="ghost"
      size="icon-sm"
      className={cn("shrink-0 text-muted-foreground", className)}
      aria-label={label}
      onClick={onPress}
    />
  );

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger render={button}>
          <Icon aria-hidden />
        </TooltipTrigger>
        <TooltipContent isPassive>{tip}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** Whether an issue of the rule can be switched off at one node or call. */
export const canIgnorePlaces = (ruleId: string): boolean =>
  REASONS_TO_STAY_ON[ruleId] === undefined && !takesNoPlace(ruleId);

/** "calls", "nodes", or "places" where they are of both kinds. */
const getPlaceWord = (places: readonly IssueSubject[]): string => {
  const isAllCalls = places.every(({ kind }) => kind === "edge");
  const isAllNodes = places.every(({ kind }) => kind === "node");
  if (isAllCalls) return "calls";
  return isAllNodes ? "nodes" : "places";
};

/** What the entry for the whole design covers, which is more than what the board shows now. */
const formatCover = (places: readonly IssueSubject[]): string => {
  const [only, ...others] = places;
  if (others.length > 0) {
    return `All ${places.length.toString()} ${getPlaceWord(places)}, and any new one`;
  }
  return only?.kind === "edge" ? "Every call, and any new one" : "Every node, and any new one";
};

/** Why an issue has no ignore trigger, at the foot of its card. */
export function StayReason({ ruleId }: StayReasonProps) {
  const { canSwitch } = useIgnoreSwitch();
  const reason = REASONS_TO_STAY_ON[ruleId];
  if (!canSwitch || reason === undefined) return null;
  return <p className="w-full text-xs text-muted-foreground">Cannot be ignored: {reason}.</p>;
}

/** The one ignore trigger of an issue. It opens the menu that switches its rule off. */
export function IgnoreIssueTrigger({
  issue,
  place,
  onChooseSingle,
  onIgnored,
  findFocusAfter,
  isOnTheRow = false,
}: IgnoreIssueTriggerProps) {
  const { canSwitch, describePlace, ignore } = useIgnoreSwitch();
  const gitProvider = useRepositoryBinding()?.home.remote?.gitProvider;
  // Read as the menu closes: a choice can take the trigger off the screen with it.
  const focusAfterClose = useRef<HTMLElement | null>(null);
  if (!canSwitch || REASONS_TO_STAY_ON[issue.ruleId] !== undefined) return null;

  const handleIgnore = (at?: IssueSubject) => {
    ignore(issue.ruleId, at);
    onIgnored?.();
    focusAfterClose.current = findFocusAfter();
    focusAfterClose.current?.focus();
  };
  const getFinalFocus = () => {
    const target = focusAfterClose.current;
    focusAfterClose.current = null;
    return target ?? true;
  };

  const atPlace = place !== undefined && canIgnorePlaces(issue.ruleId) ? place : undefined;
  const isChoosing =
    atPlace === undefined && onChooseSingle !== undefined && canIgnorePlaces(issue.ruleId);
  const first: ActionEntry[] = [
    ...(atPlace === undefined
      ? []
      : [
          {
            name: `Ignore for this ${atPlace.kind === "edge" ? "call" : "node"}`,
            line: describePlace(atPlace),
            onSelect: () => {
              handleIgnore(atPlace);
            },
          },
        ]),
    ...(isChoosing
      ? [
          {
            name: `Choose single ${getPlaceWord(issue.subjects)}`,
            line: `Opens the ${issue.subjects.length.toString()} ${getPlaceWord(issue.subjects)} in the list`,
            onSelect: () => {
              focusAfterClose.current = onChooseSingle();
            },
          },
        ]
      : []),
  ];
  const forDesign: ActionEntry = {
    name: "Ignore for this design",
    line: formatCover(issue.subjects),
    onSelect: () => {
      handleIgnore();
    },
  };

  const where = atPlace === undefined ? "" : ` at ${describePlace(atPlace)}`;
  const trigger = (
    <Button
      variant="ghost"
      size="icon-sm"
      className={cn("shrink-0 text-muted-foreground", isOnTheRow && ON_THE_ROW)}
      aria-label={`Ignore ${issue.title.toLowerCase()}${where}`}
    >
      <IGNORE_ICON aria-hidden />
    </Button>
  );

  const note = getDesignNote(gitProvider);
  return (
    <ActionMenu
      trigger={trigger}
      align="end"
      groups={[[...first, forDesign]]}
      note={note}
      finalFocus={getFinalFocus}
    />
  );
}
