"use client";

import { useEffect, useRef } from "react";

import type { ReactNode } from "react";

interface PinnedReadingsProps {
  /** The section's name for a screen reader, as "<title>, now". */
  label: string;
  children: ReactNode;
}

/**
 * A panel's headline readings, kept in view while the form below them scrolls.
 *
 * The 1 px shadow is the rule under the block, so it stays when the next section's own rule has
 * scrolled away. The scroller's top padding follows the block's height, so a field that takes focus
 * stops below the block rather than under it.
 */
export function PinnedReadings({ label, children }: PinnedReadingsProps) {
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const section = sectionRef.current;
    const scroller = section?.closest<HTMLElement>("[data-slot=sidebar-content]");
    if (!section || !scroller) return;

    const observer = new ResizeObserver(() => {
      scroller.style.scrollPaddingTop = `${String(section.offsetHeight)}px`;
    });
    observer.observe(section);

    return () => {
      observer.disconnect();
      scroller.style.scrollPaddingTop = "";
    };
  }, []);

  return (
    <section
      ref={sectionRef}
      aria-label={label}
      className="sticky top-0 z-10 flex flex-col gap-1 bg-sidebar p-4 shadow-[0_1px_0_var(--color-border)]"
    >
      {children}
    </section>
  );
}
