"use client";

import { Download, TriangleAlert } from "lucide-react";

import { saveAsFile } from "@/components/designs/save-as-file";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { writeDesignFile } from "./design-file";
import { useDesignStore } from "./design-provider";

interface UnsavedActionsProps {
  name: string;
}

/** Where a visitor's design is kept, and the one way to keep it after the tab closes. */
export function UnsavedActions({ name }: UnsavedActionsProps) {
  const store = useDesignStore();

  const onDownload = () => {
    const { design, workload } = store.getState();
    saveAsFile(writeDesignFile(design, workload), `${name}.design.yaml`);
  };

  return (
    <>
      <Badge
        variant="secondary"
        className="h-7 shrink-0 gap-1.5 px-2.5"
        title="A reload keeps this design. Closing the tab discards it."
      >
        <TriangleAlert aria-hidden className="size-3.5 text-muted-foreground" />
        This tab only
      </Badge>
      <Button
        size="sm"
        variant="outline"
        onClick={onDownload}
        title="Download the design file. After you sign in, Import opens it."
      >
        <Download aria-hidden data-icon="inline-start" />
        Download
      </Button>
    </>
  );
}
