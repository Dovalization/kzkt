"use client";

import { useId } from "react";

import { PanelRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar";

import { NO_SUBJECT_HINT, useHasInspectorSubject } from "./inspector-subject";

export function InspectorSheetButton() {
  const { setOpenMobile } = useSidebar();
  const hasSubject = useHasInspectorSubject();
  const hintId = useId();

  const openSheet = () => {
    if (hasSubject) setOpenMobile(true);
  };

  return (
    <>
      <Button
        variant="outline"
        size="icon-sm"
        aria-label="Open the inspector"
        aria-disabled={!hasSubject}
        aria-describedby={hasSubject ? undefined : hintId}
        className="bg-card/80 backdrop-blur-sm aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        onClick={openSheet}
      >
        <PanelRight aria-hidden />
      </Button>
      <span id={hintId} hidden>
        {NO_SUBJECT_HINT}
      </span>
    </>
  );
}
