import { type ComponentProps } from "react";

import { cn } from "@/shared/utils/cn";

interface SectionHeadingProps extends Omit<ComponentProps<"h3">, "ref"> {
  /** A `legend` heads a fieldset; a `span` heads a row that is not a section of the document. */
  as?: "h2" | "h3" | "legend" | "span";
}

/**
 * A `legend` holds an `h3`, so a fieldset's head is a heading as well as the name of its group, and
 * a screen reader that moves by heading reaches it as it reaches every other section.
 */
function SectionHeading({ as: Element = "h3", className, ...props }: SectionHeadingProps) {
  const headingClassName = cn("text-base font-semibold text-foreground", className);

  if (Element === "legend") {
    return (
      <legend data-slot="section-heading">
        <h3 className={headingClassName} {...props} />
      </legend>
    );
  }

  return <Element data-slot="section-heading" className={headingClassName} {...props} />;
}

export { SectionHeading };
