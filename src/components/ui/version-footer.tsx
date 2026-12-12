import { formatShortSha } from "@/shared/lib/version";

interface VersionFooterProps {
  commitSha: string | undefined;
}

/**
 * The commit that a deployment runs. Local development has no commit, and a line that says
 * "undefined" is worse than none, so the footer is absent there.
 */
export function VersionFooter({ commitSha }: VersionFooterProps) {
  const version = formatShortSha(commitSha);
  if (version === undefined) return null;

  return (
    <footer className="mt-auto pt-8 text-xs text-muted-foreground">
      Version <span className="font-mono">{version}</span>
    </footer>
  );
}
