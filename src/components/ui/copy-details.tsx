"use client";

import { useEffect, useState } from "react";

import { Check, Copy } from "lucide-react";

import { buildErrorDetails } from "@/shared/errors/error-details";
import { readPageVersion } from "@/shared/lib/version";
import { cn } from "@/shared/utils/cn";

import type { AppError } from "@/shared/errors/app-error";

type CopyState = "ready" | "copied" | "refused";

interface CopyDetailsProps {
  /** What could not be done: "Could not create the design". It is the first line of the copy. */
  title: string;
  error: AppError;
  className?: string;
}

const COPY_LABEL: Record<CopyState, string> = {
  ready: "Copy details",
  copied: "Copied",
  refused: "Could not copy",
};

const LABEL_BACK_AFTER_MS = 2_000;

/** Copies the details of an error, and says so in its own place. */
export function CopyDetails({ title, error, className }: CopyDetailsProps) {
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
    const browser = navigator.userAgent;
    const text = buildErrorDetails({ title, error, version: readPageVersion(), browser });
    void navigator.clipboard.writeText(text).then(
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
