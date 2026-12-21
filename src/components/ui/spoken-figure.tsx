import { cn } from "@/shared/utils/cn";

interface SpokenFigureProps {
  figure: string;
  spokenFigure: string;
  className?: string | undefined;
}

/** A figure in the mono, with the words a screen reader says in its place when the two differ. */
export function SpokenFigure({ figure, spokenFigure, className }: SpokenFigureProps) {
  const isSpokenOtherwise = spokenFigure !== figure;

  return (
    <>
      <span aria-hidden={isSpokenOtherwise} className={cn("font-mono", className)}>
        {figure}
      </span>
      {isSpokenOtherwise && <span className="sr-only">{spokenFigure}</span>}
    </>
  );
}
