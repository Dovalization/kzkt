"use client";

import { Dices } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import type { Ref } from "react";

const REGENERATE_LABEL = "Regenerate name";

interface DiceButtonProps {
  onClick: () => void;
  iconRef?: Ref<SVGSVGElement>;
}

/** The dice at the end of a title field, which draws another name. */
export function DiceButton({ onClick, iconRef }: DiceButtonProps) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              aria-label={REGENERATE_LABEL}
              variant="ghost"
              size="icon-sm"
              className="absolute inset-y-0 right-1 my-auto"
              onClick={onClick}
            />
          }
        >
          <Dices ref={iconRef} aria-hidden />
        </TooltipTrigger>
        <TooltipContent>{REGENERATE_LABEL}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
