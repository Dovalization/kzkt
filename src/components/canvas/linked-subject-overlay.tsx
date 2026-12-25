"use client";

import { type RefObject, useEffect, useState } from "react";

import { getNodeDisplayName } from "kzkt/design/display-name";
import { getEdge, getNode } from "kzkt/design/lookup";

import {
  getMarkerPlacement,
  getSubjectAnchor,
  isSubjectInView,
  type LinkedSubject,
  type MarkerPlacement,
} from "@/board/subject-links";
import { PanelCardHeader, PanelCardTitle } from "@/components/ui/panel";
import { useSidebarIfProvided } from "@/components/ui/sidebar";
import { STATUS_COLOUR } from "@/shared/lib/colours";

import { useBottomPanel } from "./bottom-panel";
import { EdgeCardBody } from "./edge-card";
import { MarkTooltip } from "./hover-panel";
import { PanelHeading } from "./inspector/health-panel";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { NodeCardBody } from "./node-card";
import { getCoveredTopPx, readInspectorCoverPx } from "./read-board-cover";
import { components } from "./registry";
import { useSolution, useSolvedDesign } from "./solution-provider";

import type { BoardView } from "@/render/board-view-state";
import type { Design } from "kzkt/design/design";

interface LinkedSubjectOverlayProps {
  hostRef: RefObject<HTMLElement | null>;
  viewRef: RefObject<BoardView | null>;
}

interface MiniCardProps {
  design: Design;
  hostRef: RefObject<HTMLElement | null>;
  screen: { minX: number; maxX: number; minY: number; maxY: number };
  side: MarkerPlacement["cardSide"];
}

interface NodeMiniCardProps extends MiniCardProps {
  nodeId: string;
}

interface EdgeMiniCardProps extends MiniCardProps {
  edgeId: string;
}

interface GroupMiniCardProps extends MiniCardProps {
  groupId: string;
}

/** Half the side of the box that the card is anchored to: the marker's disc. */
const MARKER_HALF_PX = 11;

/**
 * The board's answer to a name in the frame that has the pointer or the focus: the subject is lit,
 * and a subject that is not in view gets a marker at the edge of the board with a card by it.
 *
 * The camera cannot move while the pointer is on the frame, so the marker is placed once per
 * change of the linked subject, and again only if the camera does move.
 */
export function LinkedSubjectOverlay({ hostRef, viewRef }: LinkedSubjectOverlayProps) {
  const interaction = useInteractionStore();
  const linked = useInteraction((state) => state.linked);
  const design = useSolvedDesign();
  const { panelHeight } = useBottomPanel();
  const sidebar = useSidebarIfProvided();
  // A hover opens nothing, so the inspector covers the board only while it is already open.
  const isInspectorOver = sidebar !== null && sidebar.open && !sidebar.isMobile;
  const [marker, setMarker] = useState<MarkerPlacement | undefined>(undefined);

  useEffect(() => {
    const placeMarker = (subject: LinkedSubject | undefined): void => {
      const host = hostRef.current;
      const anchor = subject && getSubjectAnchor(subject, design, components);
      if (!host || !anchor) {
        setMarker(undefined);
        viewRef.current?.applyViewPatch({ linked: subject, linkedMarker: undefined });
        return;
      }

      const { camera } = interaction.getState();
      const screen = { width: host.clientWidth, height: host.clientHeight };
      const covered = {
        coveredTopPx: getCoveredTopPx(host),
        coveredBottomPx: panelHeight,
        coveredRightPx: isInspectorOver ? readInspectorCoverPx() : 0,
      };
      const placement = isSubjectInView(anchor, camera, screen, covered)
        ? undefined
        : getMarkerPlacement(anchor, camera, screen, covered);
      setMarker(placement);
      viewRef.current?.applyViewPatch({ linked: subject, linkedMarker: placement });
    };

    return interaction.subscribe((state, previous) => {
      const isLinkedChanged = state.linked !== previous.linked;
      const isCameraMovedWhileLinked =
        state.linked !== undefined && state.camera !== previous.camera;
      if (isLinkedChanged || isCameraMovedWhileLinked) placeMarker(state.linked);
    });
  }, [interaction, hostRef, viewRef, design, panelHeight, isInspectorOver]);

  if (!linked || !marker) return null;

  const screen = {
    minX: marker.point.x - MARKER_HALF_PX,
    maxX: marker.point.x + MARKER_HALF_PX,
    minY: marker.point.y - MARKER_HALF_PX,
    maxY: marker.point.y + MARKER_HALF_PX,
  };

  if (linked.kind === "group") {
    return (
      <GroupMiniCard
        groupId={linked.groupId}
        design={design}
        hostRef={hostRef}
        screen={screen}
        side={marker.cardSide}
      />
    );
  }

  return linked.kind === "node" ? (
    <NodeMiniCard
      nodeId={linked.nodeId}
      design={design}
      hostRef={hostRef}
      screen={screen}
      side={marker.cardSide}
    />
  ) : (
    <EdgeMiniCard
      edgeId={linked.edgeId}
      design={design}
      hostRef={hostRef}
      screen={screen}
      side={marker.cardSide}
    />
  );
}

/** The top of the node's inspector, one size down. */
function NodeMiniCard({ nodeId, design, hostRef, screen, side }: NodeMiniCardProps) {
  const solution = useSolution();
  const node = getNode(design, nodeId);
  const component = node && components.get(node.componentId);
  const state = solution.nodes[nodeId];
  const title = getNodeDisplayName(nodeId, design, components);
  const hasFigures = node !== undefined && component !== undefined && state !== undefined;
  const card = hasFigures ? (
    <NodeCardBody node={node} component={component} state={state} title={title} />
  ) : (
    <PanelCardHeader>
      <PanelCardTitle>{title}</PanelCardTitle>
    </PanelCardHeader>
  );

  return (
    <MarkTooltip hostRef={hostRef} screen={screen} tone="status-idle" side={side} isPassive>
      <div aria-hidden data-slot="linked-node-card" className="flex flex-col">
        {card}
      </div>
    </MarkTooltip>
  );
}

/** The card that the board shows for the line of the edge. */
function EdgeMiniCard({ edgeId, design, hostRef, screen, side }: EdgeMiniCardProps) {
  const edge = getEdge(design, edgeId);
  if (!edge) return null;

  return (
    <MarkTooltip hostRef={hostRef} screen={screen} tone="status-idle" side={side} isPassive>
      <div aria-hidden data-slot="linked-edge-card" className="flex flex-col">
        <EdgeCardBody edge={edge} />
      </div>
    </MarkTooltip>
  );
}

/** The group's name and how much it holds. A group has no figures of its own. */
function GroupMiniCard({ groupId, design, hostRef, screen, side }: GroupMiniCardProps) {
  const group = design.groups?.find((candidate) => candidate.id === groupId);
  const memberCount = group?.childIds.length ?? 0;
  const members = memberCount === 1 ? "1 member" : `${String(memberCount)} members`;

  return (
    <MarkTooltip
      hostRef={hostRef}
      screen={screen}
      tone={STATUS_COLOUR.idle}
      width="narrow"
      side={side}
      isPassive
    >
      <div aria-hidden data-slot="linked-group-card" className="flex flex-col gap-1 p-3">
        <PanelHeading>{group?.label ?? groupId.slice(0, 8)}</PanelHeading>
        <span className="text-xs text-muted-foreground">{members}</span>
      </div>
    </MarkTooltip>
  );
}
