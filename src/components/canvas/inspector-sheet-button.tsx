"use client";

import { PanelRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar";

import { NO_SUBJECT_HINT, useHasInspectorSubject } from "./inspector-subject";

export function InspectorSheetButton() {
  const { setOpenMobile } = useSidebar();
  const hasSubject = useHasInspectorSubject();

  const openSheet = () => {
    if (hasSubject) setOpenMobile(true);
  };

  return (
    <Button
      variant="outline"
      size="icon-sm"
      aria-label="Open the inspector"
      aria-disabled={!hasSubject}
      title={hasSubject ? undefined : NO_SUBJECT_HINT}
      className="bg-card/80 backdrop-blur-sm aria-disabled:opacity-50"
      onClick={openSheet}
    >
      <PanelRight aria-hidden />
    </Button>
  );
}
