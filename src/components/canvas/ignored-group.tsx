"use client";

import { type ReactNode, useState } from "react";

import { CONFIG_FILE } from "kzkt/cli/config";
import { ChevronRight, TriangleExclamationPoint } from "lucide-react";

import { TEXT_TONE } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

interface IgnoredGroupProps {
  count: number;
  /** The rows, drawn as those of an issue that counts. */
  children: ReactNode;
}

interface ConfigLinesProps {
  /** Why the config file cannot be used. */
  problem: string | undefined;
  notices: readonly string[];
}

/**
 * The issues of the rules that the project switches off. Closed, because they count nowhere. The
 * app writes no config file, so the way back is the last line.
 */
export function IgnoredGroup({ count, children }: IgnoredGroupProps) {
  const [isOpen, setIsOpen] = useState(false);
  const toggle = () => {
    setIsOpen((wasOpen) => !wasOpen);
  };

  return (
    <section className="flex flex-col pt-2">
      <h3>
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={toggle}
          className="focus-ring mx-2 inline-flex items-center gap-1 rounded-sm px-1 pb-0.5 text-xs font-medium text-muted-foreground"
        >
          Ignored ({count})
          <ChevronRight aria-hidden className={cn("size-3.5", isOpen && "rotate-90")} />
        </button>
      </h3>
      {isOpen && (
        <>
          {children}
          <p className="px-3 pt-1 pb-1.5 text-xs text-muted-foreground">
            <FileName name={CONFIG_FILE} /> switches these off. To switch one on again, remove its
            rule from the <FileName name="ignore" /> list.
          </p>
        </>
      )}
    </section>
  );
}

/** What the config file says that the board cannot take, or that it reads under a new name. */
export function ConfigLines({ problem, notices }: ConfigLinesProps) {
  const lines = [
    ...(problem === undefined
      ? []
      : [
          `${problem.replace(/\.?$/, ".")} No rule is switched off on the board until the file is fixed.`,
        ]),
    ...notices.map((notice) => `${CONFIG_FILE}: ${notice}`),
  ];

  return lines.map((line) => (
    <p key={line} className="flex items-start gap-2 px-3 pt-2 text-sm text-foreground">
      <TriangleExclamationPoint
        aria-hidden
        className={cn("mt-0.5 size-3.5 shrink-0", TEXT_TONE.warning)}
      />
      <span className="min-w-0">
        <WithCode text={line} />
      </span>
    </p>
  ));
}

const FileName = ({ name }: { name: string }) => <code className="font-mono">{name}</code>;

/** A sentence of the command line, with what it puts between backticks drawn as code. */
function WithCode({ text }: { text: string }) {
  return text
    .split("`")
    .map((part, index) =>
      index % 2 === 1 ? <FileName key={index} name={part} /> : <span key={index}>{part}</span>,
    );
}
