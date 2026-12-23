import type { ReactNode } from "react";

/** The id of a commit, inside a sentence. `leading-none` keeps its background from growing the line. */
export function CommitId({ children }: { children: ReactNode }) {
  return (
    <code className="rounded-sm bg-accent px-1.25 py-px font-mono text-inline-mono leading-none text-foreground">
      {children}
    </code>
  );
}
