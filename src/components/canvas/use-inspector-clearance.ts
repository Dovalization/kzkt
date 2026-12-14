"use client";

import { useEffect, useRef } from "react";

import { getSubjectBounds, panClearOfInspector } from "@/board/inspector-clearance";
import { useSidebarIfProvided } from "@/components/ui/sidebar";

import { useDesignStore } from "./design-provider";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { components } from "./registry";

import type { RefObject } from "react";

/**
 * Pans the board left just enough that the selected subject clears the inspector over the right of
 * it, so the next click aimed at the subject does not land in the panel (A77). Only a new subject,
 * or the inspector opening on one, asks, and the pan waits for the gesture that selected it to end:
 * a pan mid-drag would move the board under the pointer. A board with no sidebar around it has no
 * inspector to clear, so it never pans.
 */
export function useInspectorClearance(hostRef: RefObject<HTMLDivElement | null>): void {
  const sidebar = useSidebarIfProvided();
  const isInspectorOpen = sidebar?.open ?? false;
  const isMobile = sidebar?.isMobile ?? false;
  const subjectKey = useInteraction((state) =>
    [...state.selection.nodes, ...state.selection.edges, ...state.selection.groups].join(","),
  );
  const isIdle = useInteraction((state) => state.gesture.kind === "idle");
  const designStore = useDesignStore();
  const interaction = useInteractionStore();
  const pendingKeyRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const isOverBoard = isInspectorOpen && !isMobile;
    pendingKeyRef.current = isOverBoard && subjectKey !== "" ? subjectKey : undefined;
  }, [isInspectorOpen, isMobile, subjectKey]);

  useEffect(() => {
    if (!isIdle || pendingKeyRef.current === undefined) return;
    pendingKeyRef.current = undefined;

    const host = hostRef.current;
    const panel = document.querySelector<HTMLElement>('[data-slot="sidebar-container"]');
    if (!host || !panel) return;
    const { camera, selection } = interaction.getState();
    const bounds = getSubjectBounds(designStore.getState().design, components, selection);
    if (!bounds) return;

    const screen = { width: host.clientWidth, height: host.clientHeight };
    const cleared = panClearOfInspector(camera, screen, bounds, panel.offsetWidth);
    if (cleared !== camera) interaction.getState().setCamera(cleared);
  }, [isIdle, isInspectorOpen, subjectKey, hostRef, designStore, interaction]);
}
