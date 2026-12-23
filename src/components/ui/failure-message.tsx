import { TextWithArrows } from "@/components/ui/arrow-to";
import { CopyDetails } from "@/components/ui/copy-details";
import { FAILURE_ICON, FAILURE_TINT } from "@/components/ui/failure-look";
import { buildErrorDetails, describeErrorDetail } from "@/shared/errors/error-details";
import { cn } from "@/shared/utils/cn";

import type { AppError } from "@/shared/errors/app-error";
import type { ReactNode } from "react";

interface FailureMessageProps {
  /** What could not be done: "Could not create the design". */
  title: string;
  error: AppError;
  /** The control that takes the step of the error, where this place has one. */
  action?: ReactNode;
}

/** The version that `buildVersionMetadata` puts in each page. */
const readVersion = (): string | undefined =>
  document.querySelector<HTMLMetaElement>('meta[name="version"]')?.content;

/**
 * Why the action of a window failed, above its buttons, with the look of the red toast. It is read
 * out when it appears, so a window takes it away before it tries again.
 */
export function FailureMessage({ title, error, action }: FailureMessageProps) {
  const detail = describeErrorDetail(error);
  const buildText = () =>
    buildErrorDetails({ title, error, version: readVersion(), browser: navigator.userAgent });

  return (
    <div
      role="alert"
      data-slot="failure-message"
      className={cn("overflow-hidden rounded-lg text-sm ring-1", FAILURE_TINT)}
    >
      <div className="flex items-center gap-3 px-3.5 py-2.5">
        <span className="shrink-0">{FAILURE_ICON}</span>
        <div className="min-w-0 flex-1 wrap-anywhere">
          <p className="font-semibold">{title}</p>
          <p className="text-muted-foreground">
            <TextWithArrows text={error.reason} />
          </p>
          <p className="text-muted-foreground">
            <TextWithArrows text={error.nextStep} />
          </p>
          {/* Under the words, because a window is narrow and a label such as "Add repositories" is not. */}
          {action && <div className="mt-2 empty:hidden">{action}</div>}
        </div>
      </div>
      {detail !== undefined && (
        <div className="flex items-center gap-3 border-t border-destructive/25 px-3.5 py-2 text-xs leading-4 text-muted-foreground">
          <span title={detail} className="line-clamp-2 min-w-0 flex-1 wrap-anywhere">
            {detail}
          </span>
          <CopyDetails buildText={buildText} />
        </div>
      )}
    </div>
  );
}
