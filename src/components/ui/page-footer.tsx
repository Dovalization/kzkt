import { formatShortSha } from "@/shared/lib/version";

import { SourceLinks } from "./source-links";

interface PageFooterProps {
  commitSha: string | undefined;
}

/**
 * The method and the source, and the commit that a deployment runs. Local development has no
 * commit, and a line that says "undefined" is worse than none, so the version is absent there.
 */
export function PageFooter({ commitSha }: PageFooterProps) {
  const version = formatShortSha(commitSha);

  return (
    <footer className="mt-auto flex flex-wrap items-baseline gap-x-4 gap-y-1.5 pt-8 text-xs text-muted-foreground">
      <SourceLinks />
      {version !== undefined && (
        <span className="ml-auto">
          Version <span className="font-mono">{version}</span>
        </span>
      )}
    </footer>
  );
}
