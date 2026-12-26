import {
  ArrowBigDownDash,
  Ban,
  CircleDashed,
  FlagTriangleRight,
  Funnel,
  Layers,
  PowerOff,
  RefreshCcw,
  TriangleExclamationPoint,
  X,
} from "lucide-react";

import type { NodeStatus } from "kzkt/primitives";
import type { Severity } from "kzkt/registry/rule";
import type { SVGProps } from "react";

/** Keyed on both a `NodeStatus` and a fault label, exactly like `BY_STATUS`/`FIGURE_ICON`
 *  in `type-icons.ts` — see `StatusIcon`. */
const ICON_BY_KEY: Record<string, typeof X> = {
  idle: CircleDashed,
  queueing: Layers,
  limited: Funnel,
  shedding: Ban,
  saturated: ArrowBigDownDash,
  down: PowerOff,
  "retry-storm": RefreshCcw,
  errors: X,
  backlog: Layers,
};

export interface StatusIconProps extends SVGProps<SVGSVGElement> {
  /** A fault's label, e.g. `"errors"` — unused once `status` or `severity` resolves it. */
  label?: string | undefined;
  status?: NodeStatus | undefined;
  isFailing?: boolean | undefined;
  severity?: Severity | undefined;
}

/**
 * The one place the frame resolves "which icon does this badge or finding wear" — mirrors
 * `getStatusBadgeIcon` and `getFindingIcon` in `type-icons.ts` branch for branch, so a panel
 * can never show a different shape from the disc that raised it. Three call sites had
 * their own copy of this branching before — a `BADGE_ICON` map, a severity ternary, a
 * bare-icon fallback, each drifting slightly — which is what this replaced.
 *
 * `error` takes `X`, the same shape the generic "failing, no matching status" case wears.
 * `warn` is the one place where the panel and the disc differ on purpose: a panel has room for
 * the triangle of the Issues panel, and a disc draws only its "!". `info` takes
 * `FlagTriangleRight` — see `type-icons.ts` for why. The `errors` fault reuses that same
 * `X`; `saturated` keeps its own `ArrowBigDownDash` rather than reusing either.
 */
export function StatusIcon({ label, status, isFailing, severity, ...svgProps }: StatusIconProps) {
  if (severity === "info") return <FlagTriangleRight {...svgProps} />;
  if (severity === "warn") return <TriangleExclamationPoint {...svgProps} />;
  if (severity) return <X {...svgProps} />;

  if (status) {
    const Icon = ICON_BY_KEY[status];
    if (Icon) return <Icon {...svgProps} />;
    return isFailing ? <X {...svgProps} /> : null;
  }

  const Icon = (label && ICON_BY_KEY[label]) || X;
  return <Icon {...svgProps} />;
}
