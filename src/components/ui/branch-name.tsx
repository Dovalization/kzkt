import type { ReactNode } from "react";

/** A branch name inside a sentence. In a title, a control or a list it takes the style around it. */
export function BranchName({ children }: { children: ReactNode }) {
  return <span className="font-medium text-foreground">{children}</span>;
}
