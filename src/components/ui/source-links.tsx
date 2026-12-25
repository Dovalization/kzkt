import { cn } from "@/shared/utils/cn";

const REPOSITORY_URL = "https://github.com/Dovalization/kzkt";
const MODEL_URL = `${REPOSITORY_URL}/blob/main/docs/reference/MODEL.md`;

const SOURCE_LINKS: readonly { label: string; href: string }[] = [
  { label: "How the figures are worked out", href: MODEL_URL },
  { label: "How far off they can be", href: `${MODEL_URL}#92-the-error-table` },
  { label: "Source code", href: REPOSITORY_URL },
];

interface SourceLinksProps {
  className?: string;
}

/** The method behind the figures, its error table and the source, each in a new tab. */
export function SourceLinks({ className }: SourceLinksProps) {
  return (
    <nav aria-label="The method and the source">
      <ul className={cn("flex flex-wrap gap-x-4 gap-y-1.5", className)}>
        {SOURCE_LINKS.map(({ label, href }) => (
          <li key={label}>
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="focus-ring rounded-sm underline-offset-4 hover:text-foreground hover:underline"
            >
              {label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
