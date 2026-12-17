import { type ComponentProps } from "react";

import { cn } from "@/shared/utils/cn";

interface SectionHeadingProps extends Omit<ComponentProps<"h3">, "ref"> {
  /** A `legend` heads a fieldset; a `span` heads a row that is not a section of the document. */
  as?: "h2" | "h3" | "legend" | "span";
}

function SectionHeading({ as: Element = "h3", className, ...props }: SectionHeadingProps) {
  return (
    <Element
      data-slot="section-heading"
      className={cn("text-base font-semibold text-foreground", className)}
      {...props}
    />
  );
}

export { SectionHeading };
