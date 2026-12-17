"use client";

import { PanelRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar";

export function InspectorSheetButton() {
  const { setOpenMobile } = useSidebar();

  return (
    <Button
      variant="outline"
      size="icon-sm"
      aria-label="Open the inspector"
      className="bg-card/80 backdrop-blur-sm"
      onClick={() => {
        setOpenMobile(true);
      }}
    >
      <PanelRight aria-hidden />
    </Button>
  );
}
