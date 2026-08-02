"use client";

import { useState, useTransition } from "react";

import { saveScene } from "@/app/designs/actions";
import { Button } from "@/components/ui/button";
import { shortHash } from "@/engine/content-hash";

import { useSceneStore } from "./scene-provider";

interface SaveButtonProps {
  designId: string;
}

/**
 * The cloud half of persistence. The local half is already running and needs
 * no button, which is the point of the split: this one is for keeping a design
 * across devices, not for not losing it.
 */
export function SaveButton({ designId }: SaveButtonProps) {
  const store = useSceneStore();
  const [isPending, startTransition] = useTransition();
  const [status, setStatus] = useState("");

  const handleClick = () => {
    startTransition(async () => {
      // Read at click time rather than subscribing. `useScene(s => s.scene)`
      // would re-render this button on every command in the document, to
      // display something that only changes when it is pressed.
      const { scene, workload } = store.getState();
      const result = await saveScene(designId, scene, workload);
      setStatus(result.success ? `Saved ${shortHash(result.data.hash)}` : result.message);
    });
  };

  return (
    <div className="flex items-center justify-between gap-2">
      <span className="truncate text-[13px] text-muted-foreground">{status}</span>
      <Button size="xs" variant="outline" disabled={isPending} onClick={handleClick}>
        {isPending ? "Saving…" : "Save"}
      </Button>
    </div>
  );
}
