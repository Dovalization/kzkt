import { Fragment } from "react";

import { ArrowRight } from "lucide-react";

import { cn } from "@/shared/utils/cn";

interface ArrowToProps {
  className?: string;
}

interface TextWithArrowsProps {
  text: string;
}

/** The arrow between two names or two values on screen. A screen reader hears "to". */
export function ArrowTo({ className }: ArrowToProps) {
  // The spaces are text, so a screen reader hears "A to B" and the arrow has a space each side.
  return (
    <>
      {" "}
      <ArrowRight
        aria-hidden
        className={cn(
          "inline size-[1em] shrink-0 align-[-0.125em] text-muted-foreground",
          className,
        )}
      />
      <span className="sr-only">to</span>{" "}
    </>
  );
}

/**
 * A text that is also plain text elsewhere, as a line of a commit message, with each "→" drawn as
 * the arrow. The spaces around a text arrow go, because the arrow brings its own.
 */
export function TextWithArrows({ text }: TextWithArrowsProps) {
  const parts = text.split(/ ?→ ?/);

  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={`${String(index)}:${part}`}>
          {index > 0 && <ArrowTo />}
          {part}
        </Fragment>
      ))}
    </>
  );
}
