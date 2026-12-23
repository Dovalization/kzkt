import { cn } from "@/shared/utils/cn";

import type { RequestClassKind } from "kzkt/simulation/workload";

interface RequestClassKindTagProps {
  kind: RequestClassKind;
  /** Where nothing beside the tag says read or write, a screen reader gets the word. */
  isNamed?: boolean;
  className?: string;
}

/**
 * Whether a request class reads or writes, as an "R" or a "W" in the mono font.
 *
 * It takes the 14 px box an icon took, and the colour of the text around it. The letter is hidden
 * from assistive technology. With `isNamed`, a visually hidden "reads" or "writes" stands in for
 * it, for the places where the text beside the tag does not say which.
 */
export function RequestClassKindTag({
  kind,
  isNamed = false,
  className,
}: RequestClassKindTagProps) {
  return (
    <span
      className={cn(
        "inline-flex size-3.5 shrink-0 items-center justify-center font-mono text-xs leading-none font-semibold",
        className,
      )}
    >
      <span aria-hidden>{kind === "write" ? "W" : "R"}</span>
      {isNamed && <span className="sr-only">{kind === "write" ? "writes" : "reads"}</span>}
    </span>
  );
}
