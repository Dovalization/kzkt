import { Badge } from "@/components/ui/badge";

import type { Scenario } from "@/scenario/scenario";

/** Three levels, and only the hardest one gets ink — a badge on every row says nothing. */
const TONE: Record<Scenario["difficulty"], string> = {
  easy: "text-muted-foreground",
  medium: "text-foreground",
  hard: "text-destructive",
};

interface DifficultyBadgeProps {
  difficulty: Scenario["difficulty"];
}

export function DifficultyBadge({ difficulty }: DifficultyBadgeProps) {
  return (
    <Badge variant="outline" className={`rounded-full font-mono text-xs ${TONE[difficulty]}`}>
      {difficulty}
    </Badge>
  );
}
