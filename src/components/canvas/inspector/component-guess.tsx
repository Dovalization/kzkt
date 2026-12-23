"use client";

import { useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PROVENANCE_ICON } from "@/components/ui/icons";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTrigger,
} from "@/components/ui/popover";

import { useDesignStore } from "../design-provider";
import { useInteractionStore } from "../interaction-provider";
import { focusAfter } from "./beside-the-inspector";

import type { NodeInstance } from "kzkt/design/design";

interface ComponentGuessProps {
  node: NodeInstance;
  nodeName: string;
}

const GuessIcon = PROVENANCE_ICON.assumed;

/**
 * The tag beside the component's name when an import guessed the component. Only the manifest
 * import guesses one: it marks a Deployment whose image names no component it knows.
 */
export function ComponentGuess({ node, nodeName }: ComponentGuessProps) {
  const design = useDesignStore();
  const interaction = useInteractionStore();
  const [isOpen, setOpen] = useState(false);
  const tagRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  if (node.provenance?.componentId?.source !== "assumed") return null;

  // The tag goes with the guess, so the focus goes on to the control after it.
  const unsetGuess = () => {
    if (tagRef.current) focusAfter(tagRef.current, panelRef.current);
    setOpen(false);
    design
      .getState()
      .dispatch(
        { op: "unsetProvenance", nodeId: node.id, field: "componentId" },
        `confirmed the component of ${nodeName}`,
      );
  };

  const openComponentChange = () => {
    setOpen(false);
    interaction.getState().openPaletteToChange(node.id);
  };

  const tag = <Badge variant="outline" render={<button type="button" />} />;

  return (
    <Popover open={isOpen} onOpenChange={setOpen}>
      <PopoverTrigger ref={tagRef} render={tag}>
        <GuessIcon aria-hidden />
        Guessed
      </PopoverTrigger>
      <PopoverContent ref={panelRef} align="start" aria-label="Guessed component">
        <PopoverDescription>
          The import guessed this component from the manifest.
        </PopoverDescription>
        <div className="flex gap-2">
          <Button size="sm" onClick={unsetGuess}>
            Accept
          </Button>
          <Button size="sm" variant="outline" onClick={openComponentChange}>
            Change component
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
