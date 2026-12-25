"use client";

import {
  createElement,
  Fragment,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useContext,
  useEffect,
} from "react";

import { getEdgeDisplayNameParts, getNodeDisplayName } from "kzkt/design/display-name";
import { getEdge, getNode } from "kzkt/design/lookup";
import { Group } from "lucide-react";

import {
  buildEdgeSelection,
  buildGroupSelection,
  buildNodeSelection,
  type InteractionStore,
  type Selection,
} from "@/board/store";
import {
  getSubjectId,
  isSameSubject,
  type LinkedSubject,
  toLinkedSubject,
} from "@/board/subject-links";
import { ArrowTo } from "@/components/ui/arrow-to";
import { CutText } from "@/components/ui/cut-text";
import { EdgeIcon, TYPE_ICON } from "@/components/ui/icons";
import { PlainNamesContext } from "@/components/ui/plain-names";
import { typeIconName } from "@/shared/lib/component-icons";
import { cn } from "@/shared/utils/cn";

import { useDesign } from "./design-provider";
import { TABBABLE } from "./inspector/beside-the-inspector";
import { useInteractionStore } from "./interaction-provider";
import { components } from "./registry";

import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";

interface SubjectLinkProps {
  subject: LinkedSubject;
  /** Runs after the click has selected the subject, for a panel that closes on it. */
  onSelect?: () => void;
  /** The name on one line with no icon, cut where it does not fit, for a list with an icon column. */
  isOneLine?: boolean;
  className?: string;
}

interface NodeNameProps {
  nodeId: string;
  design: Pick<Design, "nodes">;
}

interface GroupNameProps {
  groupId: string;
}

interface SubjectIconProps {
  subject: LinkedSubject;
  design: Pick<Design, "nodes">;
}

interface NamesOnOneLineProps {
  /** The one name of a node or a group, or the names of the two ends of an edge. */
  ends: readonly string[];
  /** What tells an edge from another one between the same ends. */
  qualifier?: string | undefined;
}

interface EdgeNameProps {
  edgeId: string;
  design: Pick<Design, "nodes" | "edges">;
}

/**
 * Where the last click on a link of each board was. The click changes the panel, and the browser
 * then reports the link drawn under the still pointer as entered.
 */
const lastClickByBoard = new WeakMap<InteractionStore, Point>();

const INSPECTOR_HEADER = "[data-slot=sidebar-container] section[aria-label]";

/**
 * A link in the inspector goes with the panel that it changes, and the focus with it. The focus
 * then goes to the top of the new panel, so Tab goes on from the subject that the link named.
 */
const focusTheNewPanel = (): void => {
  window.requestAnimationFrame(() => {
    if (document.activeElement !== document.body) return;
    document.querySelector(INSPECTOR_HEADER)?.querySelector<HTMLElement>(TABBABLE)?.focus();
  });
};

/**
 * A node, an edge or a group that the frame names. A hover or a focus lights it on the board, or points to
 * it with a marker when it is not in view. A click selects it and brings it into view. It never
 * moves the camera on a hover.
 *
 * A button, because it selects and does not go to an address. Its name is the visible text. The
 * marker and the card by it are `aria-hidden`: a screen reader gets the figures from the
 * inspector after the click.
 */
export function SubjectLink({ subject, onSelect, isOneLine = false, className }: SubjectLinkProps) {
  const interaction = useInteractionStore();
  const nodes = useDesign((state) => state.design.nodes);
  const edges = useDesign((state) => state.design.edges);
  const design = { nodes, edges };

  const isPlain = useContext(PlainNamesContext);
  const subjectId = getSubjectId(subject);
  const subjectKind = subject.kind;
  useEffect(() => {
    const unmounted = toLinkedSubject(subjectKind, subjectId);
    return () => {
      interaction.getState().clearLinked(unmounted);
    };
  }, [interaction, subjectKind, subjectId]);

  const handleEnter = (): void => {
    interaction.getState().setLinked(subject);
  };
  const handlePointer = (event: PointerEvent<HTMLButtonElement>): void => {
    // A click reports whole pixels, and a pointer event can report a fraction of one.
    const lastClick = lastClickByBoard.get(interaction);
    const isAtLastClick =
      lastClick !== undefined &&
      Math.abs(lastClick.x - event.clientX) < 1 &&
      Math.abs(lastClick.y - event.clientY) < 1;
    const linked = interaction.getState().linked;
    const isLinked = linked !== undefined && isSameSubject(linked, subject);
    if (isAtLastClick || isLinked) return;
    lastClickByBoard.delete(interaction);
    handleEnter();
  };
  const handleLeave = (): void => {
    interaction.getState().clearLinked(subject);
  };
  const select = (event: MouseEvent<HTMLButtonElement>): void => {
    lastClickByBoard.set(interaction, { x: event.clientX, y: event.clientY });
    const selection = buildSubjectSelection(subject);
    interaction.getState().setSelection(selection);
    interaction.getState().requestReveal(subject);
    onSelect?.();
    focusTheNewPanel();
  };

  const names = useSubjectNames(subject, design);
  // The cut names are boxes of their own, which a screen reader would read with no space between.
  const spokenName = [names.ends.join(" to "), names.qualifier].filter(Boolean).join(" · ");

  const content: ReactNode = isOneLine ? (
    <NamesOnOneLine {...names} />
  ) : subject.kind === "node" ? (
    <NodeName nodeId={subject.nodeId} design={design} />
  ) : subject.kind === "edge" ? (
    <EdgeName edgeId={subject.edgeId} design={design} />
  ) : (
    <GroupName groupId={subject.groupId} />
  );

  if (isPlain) {
    return <span className={cn("font-medium text-foreground", className)}>{content}</span>;
  }

  return (
    <button
      type="button"
      data-slot="subject-link"
      aria-label={isOneLine ? spokenName : undefined}
      onPointerEnter={handlePointer}
      onPointerMove={handlePointer}
      onPointerLeave={handleLeave}
      onFocus={handleEnter}
      onBlur={handleLeave}
      onClick={select}
      className={cn(
        "group/subject rounded-sm text-left font-medium text-foreground outline-none focus-ring",
        isOneLine ? "inline-flex max-w-full min-w-0" : "inline",
        className,
      )}
    >
      {content}
    </button>
  );
}

export const buildSubjectSelection = (subject: LinkedSubject): Selection => {
  if (subject.kind === "node") return buildNodeSelection([subject.nodeId]);
  return subject.kind === "edge"
    ? buildEdgeSelection(subject.edgeId)
    : buildGroupSelection(subject.groupId);
};

const NAME_UNDERLINE =
  "underline decoration-canvas-node-selected/50 decoration-dotted decoration-1 underline-offset-3 group-hover/subject:decoration-canvas-node-selected group-hover/subject:decoration-solid group-focus-visible/subject:decoration-canvas-node-selected group-focus-visible/subject:decoration-solid";

/**
 * The same line under an edge, from its first name to its last. It is a border because an
 * underline stops at the arrow, which is an svg. A name on one line has it too.
 */
const EDGE_UNDERLINE =
  "border-b border-dotted border-canvas-node-selected/50 group-hover/subject:border-solid group-hover/subject:border-canvas-node-selected group-focus-visible/subject:border-solid group-focus-visible/subject:border-canvas-node-selected";

const SUBJECT_ICON_CLASS = "mr-1 inline size-[0.95em] align-[-0.12em] text-canvas-edge";

const useSubjectNames = (
  subject: LinkedSubject,
  design: Pick<Design, "nodes" | "edges">,
): NamesOnOneLineProps => {
  const requestClasses = useDesign((state) => state.workload.requestClasses);
  const groups = useDesign((state) => state.design.groups);

  if (subject.kind === "node") {
    return { ends: [getNodeDisplayName(subject.nodeId, design, components)] };
  }
  if (subject.kind === "group") {
    const label = groups?.find((group) => group.id === subject.groupId)?.label;
    return { ends: [label ?? subject.groupId.slice(0, 8)] };
  }
  const edge = getEdge(design, subject.edgeId);
  if (!edge) return { ends: [subject.edgeId.slice(0, 8)] };
  const parts = getEdgeDisplayNameParts(subject.edgeId, design, components, requestClasses);
  return {
    ends: [edge.from.nodeId, edge.to.nodeId].map((nodeId) =>
      getNodeDisplayName(nodeId, design, components),
    ),
    qualifier: parts?.qualifier?.text,
  };
};

/** The icon of a node's component, or the one icon of every edge or group. */
export function SubjectIcon({ subject, design }: SubjectIconProps) {
  if (subject.kind === "group") return <Group aria-hidden />;
  if (subject.kind === "edge") return <EdgeIcon aria-hidden />;

  const component = components.get(getNode(design, subject.nodeId)?.componentId ?? "");
  return component && createElement(TYPE_ICON[typeIconName(component)], { "aria-hidden": true });
}

/** Each name is cut at its own end, so a long one leaves the other to read. The note is whole. */
function NamesOnOneLine({ ends, qualifier }: NamesOnOneLineProps) {
  const wholeName = [ends.join(" → "), qualifier].filter(Boolean).join(" · ");

  return (
    <CutText text={wholeName} className="flex min-w-0 items-baseline">
      <span className={cn("flex min-w-0 items-baseline leading-5", EDGE_UNDERLINE)}>
        {ends.map((end, index) => (
          <Fragment key={`${String(index)}:${end}`}>
            {index > 0 && (
              <span className="shrink-0 whitespace-pre">
                <ArrowTo />
              </span>
            )}
            <span className="min-w-0 truncate">{end}</span>
          </Fragment>
        ))}
      </span>
      {qualifier && (
        <span className="shrink-0 font-normal whitespace-pre text-muted-foreground">
          {" "}
          · {qualifier}
        </span>
      )}
    </CutText>
  );
}

/** The group's label after the group icon, which the selection bar's Group action also wears. */
function GroupName({ groupId }: GroupNameProps) {
  const label = useDesign(
    (state) => state.design.groups?.find((group) => group.id === groupId)?.label,
  );

  return (
    <>
      <Group aria-hidden className={SUBJECT_ICON_CLASS} />
      <span className={NAME_UNDERLINE}>{label ?? groupId.slice(0, 8)}</span>
    </>
  );
}

function NodeName({ nodeId, design }: NodeNameProps) {
  const component = components.get(getNode(design, nodeId)?.componentId ?? "");
  const icon =
    component &&
    createElement(TYPE_ICON[typeIconName(component)], {
      "aria-hidden": true,
      className: SUBJECT_ICON_CLASS,
    });

  return (
    <>
      {icon}
      <span className={NAME_UNDERLINE}>{getNodeDisplayName(nodeId, design, components)}</span>
    </>
  );
}

/** The edge icon, the two ends with the arrow between them, and what tells it from another edge. */
function EdgeName({ edgeId, design }: EdgeNameProps) {
  const requestClasses = useDesign((state) => state.workload.requestClasses);
  const edge = getEdge(design, edgeId);
  const displayName = getEdgeDisplayNameParts(edgeId, design, components, requestClasses);
  if (!edge || !displayName) return <span className={NAME_UNDERLINE}>{edgeId.slice(0, 8)}</span>;

  const ends = [edge.from.nodeId, edge.to.nodeId];
  return (
    <>
      <EdgeIcon aria-hidden className={SUBJECT_ICON_CLASS} />
      <span className={EDGE_UNDERLINE}>
        {ends.map((nodeId, index) => (
          <Fragment key={`${String(index)}:${nodeId}`}>
            {index > 0 && <ArrowTo />}
            {getNodeDisplayName(nodeId, design, components)}
          </Fragment>
        ))}
      </span>
      {displayName.qualifier && (
        <>
          {" "}
          <span className="font-normal whitespace-nowrap text-muted-foreground">
            · {displayName.qualifier.text}
          </span>
        </>
      )}
    </>
  );
}
