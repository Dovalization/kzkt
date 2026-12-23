"use client";

import {
  createElement,
  Fragment,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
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
import { EdgeIcon, TYPE_ICON } from "@/components/ui/icons";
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
  className?: string;
}

interface NodeNameProps {
  nodeId: string;
  design: Pick<Design, "nodes">;
}

interface GroupNameProps {
  groupId: string;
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
export function SubjectLink({ subject, onSelect, className }: SubjectLinkProps) {
  const interaction = useInteractionStore();
  const nodes = useDesign((state) => state.design.nodes);
  const edges = useDesign((state) => state.design.edges);
  const design = { nodes, edges };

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

  const content: ReactNode =
    subject.kind === "node" ? (
      <NodeName nodeId={subject.nodeId} design={design} />
    ) : subject.kind === "edge" ? (
      <EdgeName edgeId={subject.edgeId} design={design} />
    ) : (
      <GroupName groupId={subject.groupId} />
    );

  return (
    <button
      type="button"
      data-slot="subject-link"
      onPointerEnter={handlePointer}
      onPointerMove={handlePointer}
      onPointerLeave={handleLeave}
      onFocus={handleEnter}
      onBlur={handleLeave}
      onClick={select}
      className={cn(
        "group/subject inline rounded-sm text-left font-medium text-foreground outline-none focus-ring",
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
 * underline stops at the arrow, which is an svg.
 */
const EDGE_UNDERLINE =
  "border-b border-dotted border-canvas-node-selected/50 group-hover/subject:border-solid group-hover/subject:border-canvas-node-selected group-focus-visible/subject:border-solid group-focus-visible/subject:border-canvas-node-selected";

const SUBJECT_ICON_CLASS = "mr-1 inline size-[0.95em] align-[-0.12em] text-canvas-edge";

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
