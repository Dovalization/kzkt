"use client";

import { type RefObject, useEffect, useState } from "react";

import { getEdgeDisplayName, getNodeDisplayName } from "kzkt/design/display-name";

import { buildBodyRows, formatStatusWord, getMeterReading } from "@/board/node-figures";
import {
  getMarkerPlacement,
  getSubjectAnchor,
  isSubjectInView,
  type LinkedSubject,
  type MarkerPlacement,
} from "@/board/subject-links";
import { TextWithArrows } from "@/components/ui/arrow-to";
import { useSidebarIfProvided } from "@/components/ui/sidebar";
import { buildRenderableNodes } from "@/render/graph-layer";
import { STATUS_COLOUR, type Tone } from "@/shared/lib/colours";

import { useBottomPanel } from "./bottom-panel";
import { useEdgePanelContent } from "./edge-panel-overlay";
import { MarkTooltip } from "./hover-panel";
import { PanelHeading, PanelRow } from "./inspector/health-panel";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { getCoveredTopPx, readInspectorCoverPx } from "./read-board-cover";
import { components } from "./registry";
import { useSolution, useSolvedDesign, useSolveInput } from "./solution-provider";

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

/** What the face of a node shows, from the same functions that draw the face. */
function NodeMiniCard({ nodeId, design, hostRef, screen, side }: NodeMiniCardProps) {
  const solution = useSolution();
  const renderable = buildRenderableNodes(design, components, solution).find(
    (candidate) => candidate.id === nodeId,
  );
  const title = getNodeDisplayName(nodeId, design, components);
  const state = renderable?.state;
  const statusWord = state && formatStatusWord(state);
  const tone: Tone =
    state === undefined
      ? STATUS_COLOUR.idle
      : statusWord === "failing"
        ? "status-saturated"
        : STATUS_COLOUR[state.status];
  const meterReading = state && renderable && getMeterReading(state, renderable.nominalRps);
  const rows = buildBodyRows(state, renderable?.component?.archetype, {
    shedAbove: renderable?.component?.baseline.shedAbove,
    hasFixedReplicas: renderable?.component?.fixedReplicas,
  });

  return (
    <MarkTooltip hostRef={hostRef} screen={screen} tone={tone} width="narrow" side={side}>
      <div aria-hidden data-slot="linked-node-card" className="flex flex-col gap-2 p-3">
        <PanelHeading>{title}</PanelHeading>
        <div className="flex flex-col">
          {statusWord !== undefined && <PanelRow label="status" value={statusWord} isWords />}
          {meterReading !== undefined && <PanelRow label="load" value={meterReading} />}
          {rows
            .filter((row) => row.value !== undefined)
            .map((row) => (
              <PanelRow key={row.label} label={row.label} value={row.value} />
            ))}
        </div>
      </div>
    </MarkTooltip>
  );
}

/** The body of the board's own panel for the edge, under the edge's display name. */
function EdgeMiniCard({ edgeId, design, hostRef, screen, side }: EdgeMiniCardProps) {
  const isSelected = useInteraction((state) => state.selection.edges.has(edgeId));
  const content = useEdgePanelContent(edgeId, { isSelected });
  const { workload } = useSolveInput();
  const title = getEdgeDisplayName(edgeId, design, components, workload.requestClasses);
  const tone = content?.tone ?? STATUS_COLOUR.idle;

  return (
    <MarkTooltip hostRef={hostRef} screen={screen} tone={tone} width="narrow" side={side}>
      <div aria-hidden data-slot="linked-edge-card" className="flex flex-col">
        <div className="p-3 pb-0">
          <PanelHeading>
            <TextWithArrows text={title} />
          </PanelHeading>
        </div>
        {content?.body}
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
    >
      <div aria-hidden data-slot="linked-group-card" className="flex flex-col gap-1 p-3">
        <PanelHeading>{group?.label ?? groupId.slice(0, 8)}</PanelHeading>
        <span className="text-xs text-muted-foreground">{members}</span>
      </div>
    </MarkTooltip>
  );
}
