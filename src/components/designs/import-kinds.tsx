import { File, ShipWheel, Telescope } from "lucide-react";

import { components } from "@/components/canvas/registry";
import { TYPE_ICON } from "@/components/ui/icons";
import { CATEGORY_TEXT } from "@/shared/lib/colours";
import { typeIconName } from "@/shared/lib/component-icons";
import { cn } from "@/shared/utils/cn";

import type { ImportSource } from "@/components/designs/detect-import-source";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export const IMPORT_KINDS: Record<
  ImportSource,
  { name: string; icon: LucideIcon; endings: readonly string[]; says: string; reading: string }
> = {
  kubernetes: {
    name: "Kubernetes",
    icon: ShipWheel,
    endings: [".yaml"],
    says: "Your workloads and services become nodes, with their replicas and the calls between them.",
    reading: "These are Kubernetes manifests.",
  },
  otel: {
    name: "OpenTelemetry",
    icon: Telescope,
    endings: [".json", ".jsonl", ".gz"],
    says: "The services in your traces and who calls whom, with the rates and times that were measured.",
    reading: "This is an OpenTelemetry trace export.",
  },
  design: {
    name: "Design file",
    icon: File,
    endings: [".design.yaml"],
    says: "A design from KZKT, exactly as somebody saved it, with its traffic.",
    reading: "This is a design file.",
  },
};

const KIND_ORDER: readonly ImportSource[] = ["kubernetes", "otel", "design"];

interface ImportKindCardsProps {
  /** Every card steps back, while a file is over the page. */
  isFaded: boolean;
  /** The kind of the file that is being read, whose card stands out. */
  readingKind: ImportSource | undefined;
}

/** What each kind of file gives, with a small picture of it: not a choice, the file says its kind. */
export function ImportKindCards({ isFaded, readingKind }: ImportKindCardsProps) {
  return (
    <ul className="grid gap-3.5 sm:grid-cols-3">
      {KIND_ORDER.map((kind) => {
        const { name, icon: Icon, endings, says } = IMPORT_KINDS[kind];
        const isRead = readingKind === kind;
        const isPassedOver = isFaded || (readingKind !== undefined && !isRead);

        return (
          <li
            key={kind}
            className={cn(
              "flex flex-col overflow-hidden rounded-[10px] border border-border transition-opacity motion-reduce:transition-none",
              isRead && "border-primary ring-3 ring-ring",
              isPassedOver && "opacity-45",
            )}
          >
            <span className="flex h-19 items-center justify-center border-b border-border bg-(--canvas-field)">
              <KindPicture kind={kind} />
            </span>
            <span className="flex flex-col gap-1 px-2.5 py-2.5">
              <span className="flex items-center gap-1.5">
                <Icon aria-hidden className="size-3.5 shrink-0" />
                <span className="text-base font-semibold">{name}</span>
                <span className="ml-auto flex gap-0.5">
                  {endings.map((ending) => (
                    <code
                      key={ending}
                      className="rounded-sm border border-border px-1 font-mono text-xs text-muted-foreground"
                    >
                      {ending}
                    </code>
                  ))}
                </span>
              </span>
              <span className="text-xs leading-4.5 text-muted-foreground">{says}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

interface MarkProps {
  componentId: string;
  x: number;
  y: number;
  scale?: number;
}

/** A mark of the board, as a card of a node wears it. */
function Mark({ componentId, x, y, scale = 1 }: MarkProps) {
  const component = components.get(componentId);
  if (!component) return null;
  const Icon = TYPE_ICON[typeIconName(component)];

  return (
    <g
      transform={`translate(${String(x)} ${String(y)}) scale(${String(scale)})`}
      className={CATEGORY_TEXT[component.category]}
    >
      <circle r={9} fill="currentColor" />
      <Icon x={-5.5} y={-5.5} size={11} strokeWidth={2.2} className="text-background" />
    </g>
  );
}

function Call({ d }: { d: string }) {
  return (
    <path
      d={d}
      fill="none"
      strokeWidth={1.5}
      strokeDasharray="4 3"
      className="stroke-canvas-edge"
    />
  );
}

/** The file at the left, the arrow, and the system it gives at the right. */
function Picture({ children }: { children: ReactNode }) {
  return (
    <svg aria-hidden viewBox="0 0 260 64" className="h-16 w-65 max-w-full">
      {children}
      <path
        d="M116 32h14m-5-5 5 5-5 5"
        fill="none"
        strokeWidth={1.5}
        className="stroke-muted-foreground"
      />
    </svg>
  );
}

function KindPicture({ kind }: { kind: ImportSource }) {
  if (kind === "kubernetes") {
    return (
      <Picture>
        <g fontSize={8} className="fill-muted-foreground font-mono">
          <text x={24} y={17}>
            kind: Ingress
          </text>
          <text x={24} y={28}>
            kind: Deployment
          </text>
          <text x={24} y={39} className="fill-muted-foreground-subtle">
            replicas: 3
          </text>
          <text x={24} y={50}>
            kind: StatefulSet
          </text>
        </g>
        <Call d="M162 32h58" />
        <Mark componentId="load-balancer" x={162} y={32} />
        <Mark componentId="app-server" x={191} y={32} />
        <Mark componentId="sql-store" x={220} y={32} />
      </Picture>
    );
  }
  if (kind === "otel") {
    return (
      <Picture>
        <g className="fill-canvas-category-compute">
          <rect x={30} y={13} width={76} height={6} rx={1} />
          <rect x={38} y={25} width={54} height={6} rx={1} />
        </g>
        <rect x={44} y={37} width={24} height={6} rx={1} className="fill-canvas-category-storage" />
        <rect
          x={70}
          y={49}
          width={32}
          height={6}
          rx={1}
          className="fill-canvas-category-messaging"
        />
        <Call d="M165 32h24V14h26" />
        <Call d="M189 32v18h26" />
        <Mark componentId="app-server" x={165} y={32} />
        <Mark componentId="nosql-store" x={217} y={14} />
        <Mark componentId="queue" x={217} y={50} />
      </Picture>
    );
  }
  return (
    <Picture>
      <path
        d="M52 6h24l12 12v40H52z"
        fill="none"
        strokeWidth={1.5}
        strokeLinejoin="round"
        className="stroke-muted-foreground"
      />
      <Call d="M62 42h16" />
      <Mark componentId="app-server" x={61} y={42} scale={0.6} />
      <Mark componentId="sql-store" x={79} y={42} scale={0.6} />
      <Call d="M162 16h56" />
      <Call d="M190 16v32h28" />
      <Mark componentId="load-balancer" x={162} y={16} />
      <Mark componentId="app-server" x={190} y={16} />
      <Mark componentId="nosql-store" x={220} y={16} />
      <Mark componentId="sql-store" x={220} y={48} />
    </Picture>
  );
}
