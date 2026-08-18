import { StatusIcon } from "@/components/canvas/status-icon";
import { SEVERITY_COLOUR, STATUS_COLOUR, textTone } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { Section, Tile } from "../design-system/scaffold";

import type { Severity } from "@/registry/rule";
import type { NodeStatus } from "@/shared/lib/primitives";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Which glyph a badge or a finding wears, resolved in one place.
 *
 * This mirrors `statusBadgeIconFor` and `findingIcon` in `type-icons.ts` branch
 * for branch, so a panel can never show a different shape from the disc that
 * raised it. Three call sites had their own copy of the branching before, each
 * drifting slightly.
 *
 * The precedence row at the bottom is the part worth reading. Resolution is
 * `severity` → `status` → `label`, and it does not fall through: a healthy node
 * with an `errors` label renders NOTHING, because the status branch was entered
 * and answered.
 */
const meta = {
  title: "Canvas/StatusIcon",
  component: StatusIcon,
  tags: ["autodocs"],
  parameters: { layout: "padded" },
} satisfies Meta<typeof StatusIcon>;

export default meta;

type Story = StoryObj<typeof meta>;

const STATUSES: readonly NodeStatus[] = [
  "idle",
  "healthy",
  "queueing",
  "shedding",
  "saturated",
  "down",
];

const SEVERITIES: readonly Severity[] = ["error", "warn", "info"];

/** The faults a badge can name, which share `ICON_BY_KEY` with the statuses above. */
const LABELS = ["errors", "backlog", "something-unmapped"] as const;

/** Renders nothing at all — the one empty cell, and it needs saying out loud. */
const EMPTY = "—";

export const AllStates: Story = {
  render: () => (
    <div className="flex flex-col">
      <Section
        title="By status"
        hint="A node's own condition. `healthy` is deliberately absent from the icon map — a node that is keeping up wears no mark at all."
      >
        {STATUSES.map((status) => (
          <Tile key={status} name={status}>
            <div className="flex h-7 items-center">
              <StatusIcon
                status={status}
                className={cn("size-7", textTone({ tone: STATUS_COLOUR[status] }))}
              />
            </div>
            {status === "healthy" && (
              <span className="text-2xs text-muted-foreground-subtle">{EMPTY} renders null</span>
            )}
          </Tile>
        ))}
      </Section>

      <Section
        title="By severity"
        hint="A rule that fired. `error` and `warn` share one glyph on purpose — colour carries how bad it is, the shape only says a rule spoke."
      >
        {SEVERITIES.map((severity) => (
          <Tile key={severity} name={severity}>
            <div className="flex h-7 items-center">
              <StatusIcon
                severity={severity}
                className={cn("size-7", textTone({ tone: SEVERITY_COLOUR[severity] }))}
              />
            </div>
          </Tile>
        ))}
      </Section>

      <Section
        title="By fault label"
        hint="The fallback path, keyed on a string rather than an enum — so an unrecognised label still gets a mark rather than disappearing."
      >
        {LABELS.map((label) => (
          <Tile key={label} name={label}>
            <div className="flex h-7 items-center">
              <StatusIcon label={label} className="size-7 text-muted-foreground" />
            </div>
          </Tile>
        ))}
        <Tile name="no props at all">
          <div className="flex h-7 items-center">
            <StatusIcon className="size-7 text-muted-foreground" />
          </div>
        </Tile>
      </Section>

      <Section
        title="Precedence"
        hint="severity beats status beats label, and the status branch does not fall through — which is why the third tile is empty rather than showing the label's glyph."
      >
        <Tile name="severity + status">
          <div className="flex h-7 items-center">
            <StatusIcon severity="info" status="down" className="size-7 text-status-idle" />
          </div>
          <span className="text-center text-2xs text-muted-foreground-subtle">severity wins</span>
        </Tile>
        <Tile name="status + label">
          <div className="flex h-7 items-center">
            <StatusIcon status="down" label="errors" className="size-7 text-status-down" />
          </div>
          <span className="text-center text-2xs text-muted-foreground-subtle">status wins</span>
        </Tile>
        <Tile name="healthy + label">
          <div className="flex h-7 items-center text-2xs text-muted-foreground-subtle">{EMPTY}</div>
          <span className="text-center text-2xs text-muted-foreground-subtle">nothing drawn</span>
        </Tile>
        <Tile name="healthy + isFailing">
          <div className="flex h-7 items-center">
            <StatusIcon status="healthy" isFailing className="size-7 text-status-saturated" />
          </div>
          <span className="text-center text-2xs text-muted-foreground-subtle">the fallback</span>
        </Tile>
      </Section>
    </div>
  ),
};
