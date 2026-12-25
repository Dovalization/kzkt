import { Check } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { UNAVAILABLE_PLACE_TEXT } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import type { ReactNode } from "react";

interface PlaceTextProps {
  icon: ReactNode;
  name: ReactNode;
  detail?: ReactNode;
}

interface PlaceOptionProps extends PlaceTextProps {
  isSelected: boolean;
  tabIndex: number;
  onSelect: () => void;
}

/** The one step that would let a place hold the design, and the page it goes to. */
export interface PlaceAction {
  label: string;
  accessibleName: string;
  href: string;
}

interface UnavailablePlaceProps extends PlaceTextProps {
  action?: PlaceAction | undefined;
}

const PLACE_ROW = "flex w-full items-center gap-3 px-3.5 py-2.5 text-left";

/** A place the design can go: one radio of a list, with a check at the right while it is chosen. */
export function PlaceOption({ isSelected, tabIndex, onSelect, ...text }: PlaceOptionProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={isSelected}
      tabIndex={tabIndex}
      onClick={onSelect}
      className={cn(
        PLACE_ROW,
        "text-foreground transition-colors outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset aria-checked:bg-muted",
      )}
    >
      <PlaceText {...text} />
      <Check
        aria-hidden
        className={cn("size-4 shrink-0 text-primary", !isSelected && "invisible")}
      />
    </button>
  );
}

/**
 * A place that cannot hold the design yet, and the one step that would let it.
 *
 * A plain `<a>`, because both steps leave the app: Connect is a Route Handler that redirects to
 * the provider, and the other is the provider's own page.
 */
export function UnavailablePlace({ action, ...text }: UnavailablePlaceProps) {
  const actionClassName = buttonVariants({
    variant: "outline",
    size: "sm",
    className: "shrink-0 text-foreground",
  });

  return (
    <div className={cn(PLACE_ROW, "bg-background", UNAVAILABLE_PLACE_TEXT)}>
      <PlaceText {...text} isDimmed />
      {action !== undefined && (
        <a href={action.href} aria-label={action.accessibleName} className={actionClassName}>
          {action.label}
        </a>
      )}
    </div>
  );
}

/** The icon, the name and the detail. In a row that is not available, all three take its dim colour. */
function PlaceText({
  icon,
  name,
  detail,
  isDimmed = false,
}: PlaceTextProps & { isDimmed?: boolean }) {
  const quietText = isDimmed ? undefined : "text-muted-foreground";
  return (
    <>
      <span className={cn("shrink-0 [&>svg]:size-4.5", quietText)}>{icon}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm font-medium">{name}</span>
        {detail !== undefined && (
          <span className={cn("text-sm leading-snug text-pretty", quietText)}>{detail}</span>
        )}
      </span>
    </>
  );
}
