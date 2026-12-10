"use client";

import { Download, TriangleAlert } from "lucide-react";

import { saveAsFile } from "@/components/designs/save-as-file";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { writeDesignFile } from "./design-file";
import { useDesignStore } from "./design-provider";

interface PlaygroundActionsProps {
  fileName: string;
}

/** What a board that keeps nothing must say before the visitor loses work, and the way to keep it. */
export function PlaygroundActions({ fileName }: PlaygroundActionsProps) {
  const store = useDesignStore();

  const onDownload = () => {
    const { design, workload } = store.getState();
    saveAsFile(writeDesignFile(design, workload), fileName);
  };

  return (
    <>
      <Badge variant="secondary" className="h-7 shrink-0 gap-1.5 px-2.5">
        <TriangleAlert aria-hidden className="size-3.5 text-muted-foreground" />
        Not saved. A reload starts over.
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
