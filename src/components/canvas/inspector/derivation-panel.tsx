import type { Derivation } from "@/engine/schema";

interface DerivationPanelProps {
  derivation: Derivation;
}

const round = (value: number) =>
  Math.abs(value) >= 100 ? Math.round(value) : Number(value.toFixed(2));

/**
 * The solver's working, which is the answer to "why is this 320%?".
 *
 * The equation is shown and never evaluated — it is a sentence about how the
 * number was reached, not an expression the tool computes. Showing the terms
 * beside it is what turns a percentage into something arguable: a reader who
 * disagrees can see exactly which input they disagree with.
 */
export function DerivationPanel({ derivation }: DerivationPanelProps) {
  return (
    <section className="flex flex-col gap-2 border-t border-border p-4">
      <h3 className="text-xs tracking-wide text-muted-foreground uppercase">Why</h3>

      <p className="font-mono text-xs leading-relaxed text-foreground/90">{derivation.equation}</p>

      <dl className="flex flex-col gap-1">
        {derivation.terms.map((term) => (
          <div key={term.label} className="flex items-baseline justify-between gap-3">
            <dt className="text-xs text-muted-foreground">{term.label}</dt>
            <dd className="font-mono text-xs">
              {round(term.value)}
              {term.unit && term.unit !== "count" ? ` ${term.unit}` : ""}
            </dd>
          </div>
        ))}
      </dl>

      {derivation.contributors && derivation.contributors.length > 0 && (
        <div className="mt-1 flex flex-col gap-1">
          <h4 className="text-xs tracking-wide text-muted-foreground uppercase">
            Where it came from
          </h4>
          {derivation.contributors.map((contributor) => (
            <div
              key={`${contributor.edgeId}:${contributor.classId ?? ""}`}
              className="flex items-baseline justify-between gap-3"
            >
              <span className="truncate text-xs text-muted-foreground">
                {contributor.classId ?? "all"}
              </span>
              <span className="font-mono text-xs">
                {round(contributor.rps)} rps · {Math.round(contributor.sharePct)}%
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
