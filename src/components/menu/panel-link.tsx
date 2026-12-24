import Link from "next/link";

import { ArrowRight } from "lucide-react";

/** Where a panel's whole list is, right of its title. */
export function PanelLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="inline-flex shrink-0 items-center gap-2 rounded-md text-sm text-primary underline-offset-4 hover:underline focus-ring"
    >
      {label}
      <ArrowRight aria-hidden className="size-4" />
    </Link>
  );
}
