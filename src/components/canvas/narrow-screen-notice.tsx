"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";

export function NarrowScreenNotice() {
  const [isDismissed, setIsDismissed] = useState(false);

  if (isDismissed) return null;

  return (
    <div
      role="note"
      className="flex shrink-0 items-center gap-3 border-b border-border bg-card/60 px-3 py-1.5 text-xs text-muted-foreground"
    >
      <p className="min-w-0 flex-1 leading-snug">
        KZKT is made for a screen that is 1,024 px wide or more. On a narrower screen, some parts do
        not fit well.
      </p>
      <Button
        variant="ghost"
        size="xs"
        onClick={() => {
          setIsDismissed(true);
        }}
      >
        Dismiss
      </Button>
    </div>
  );
}
