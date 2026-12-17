import type { ReactNode } from "react";

interface DesignNoticeProps {
  title: string;
  children: ReactNode;
}

/** The page of a design that cannot be drawn: the sentence that says why, and what to try. */
export function DesignNotice({ title, children }: DesignNoticeProps) {
  return (
    <main className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
      <h1 className="text-base font-semibold">{title}</h1>
      <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">{children}</p>
    </main>
  );
}
