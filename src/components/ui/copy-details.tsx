"use client";

import { useEffect, useState } from "react";

import { Check, Copy } from "lucide-react";

import { cn } from "@/shared/utils/cn";

type CopyState = "ready" | "copied" | "refused";

interface CopyDetailsProps {
  /** Built at the press, because it reads the browser. */
  buildText: () => string;
  className?: string;
}

const COPY_LABEL: Record<CopyState, string> = {
  ready: "Copy details",
  copied: "Copied",
  refused: "Could not copy",
};

const LABEL_BACK_AFTER_MS = 2_000;

/** Copies the details of an error, and says so in its own place. */
export function CopyDetails({ buildText, className }: CopyDetailsProps) {
  const [state, setState] = useState<CopyState>("ready");

  useEffect(() => {
    if (state === "ready") return;
    const timer = setTimeout(() => {
      setState("ready");
    }, LABEL_BACK_AFTER_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [state]);

  const handleCopy = () => {
    void navigator.clipboard.writeText(buildText()).then(
      () => {
        setState("copied");
      },
      () => {
        setState("refused");
      },
    );
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={cn(
        "focus-ring inline-flex shrink-0 items-center gap-1.5 rounded-sm text-xs leading-4 text-foreground hover:underline [&>svg]:size-3.25",
        className,
      )}
    >
      {state === "copied" ? <Check aria-hidden /> : <Copy aria-hidden />}
      <span aria-live="polite">{COPY_LABEL[state]}</span>
    </button>
  );
}
