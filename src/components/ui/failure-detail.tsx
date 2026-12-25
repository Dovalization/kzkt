import { CopyDetails } from "@/components/ui/copy-details";
import { CutText } from "@/components/ui/cut-text";
import { buildErrorDetails, describeErrorDetail } from "@/shared/errors/error-details";
import { cn } from "@/shared/utils/cn";

import type { AppError } from "@/shared/errors/app-error";

interface FailureDetailProps {
  /** What could not be done: "Could not create the design". It is the first line of the copy. */
  title: string;
  error: AppError;
  className?: string;
}

/** The version that `buildVersionMetadata` puts in each page. */
const readVersion = (): string | undefined =>
  document.querySelector<HTMLMetaElement>('meta[name="version"]')?.content;

/** What was really said, on one line, and the copy of all of it. Nothing where there is nothing to add. */
export function FailureDetail({ title, error, className }: FailureDetailProps) {
  const detail = describeErrorDetail(error);
  if (detail === undefined) return null;

  const buildText = () =>
    buildErrorDetails({ title, error, version: readVersion(), browser: navigator.userAgent });

  return (
    <div
      data-slot="failure-detail"
      className={cn("flex items-center gap-3 text-xs leading-4 text-muted-foreground", className)}
    >
      <CutText text={detail} isFocusable className="line-clamp-2 min-w-0 flex-1 wrap-anywhere" />
      <CopyDetails buildText={buildText} />
    </div>
  );
}
