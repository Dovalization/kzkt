import { Fragment } from "react";

import { ArrowRight } from "lucide-react";

import { cn } from "@/shared/utils/cn";

interface ArrowToProps {
  className?: string | undefined;
}

interface TextWithArrowsProps {
  text: string;
}

interface FromToProps {
  from: string;
  to: string;
}

function ArrowGlyph({ className }: ArrowToProps) {
  return (
    <ArrowRight
      aria-hidden
      className={cn("inline size-[1em] shrink-0 align-[-0.125em] text-muted-foreground", className)}
    />
  );
}

/** The arrow between two names or two values on screen. A screen reader hears "to". */
export function ArrowTo({ className }: ArrowToProps) {
  // The spaces are text, so a screen reader hears "A to B" and the arrow has a space each side.
  return (
    <>
      {" "}
      <ArrowGlyph className={className} />
      <span className="sr-only">to</span>{" "}
    </>
  );
}

/** Two names with the arrow between them. Where they wrap, the line breaks after the arrow. */
export function FromTo({ from, to }: FromToProps) {
  const lastWordStart = from.lastIndexOf(" ") + 1;
  const leadingWords = from.slice(0, lastWordStart);
  const lastWord = from.slice(lastWordStart);

  // A browser breaks beside an icon even next to a no-break space, so the last word and the arrow
  // are held together as one run that does not wrap.
  return (
    <>
      {leadingWords}
      <span className="whitespace-nowrap">
        {lastWord} <ArrowGlyph />
      </span>
      <span className="sr-only">to</span> {to}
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
