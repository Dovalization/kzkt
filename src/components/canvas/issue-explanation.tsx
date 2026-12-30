import { PanelCardBody, PanelCardHeader } from "@/components/ui/panel";
import { SEVERITY_COLOUR } from "@/shared/lib/colours";

import { IssueTitle } from "./issue-title";
import { StatusIcon } from "./status-icon";

import type { Severity } from "kzkt/registry/rule";
import type { ReactNode } from "react";

interface IssueExplanationProps {
  severity: Severity;
  /** The level of the rule, where the config file gives the issue another one. */
  ruleSeverity?: Severity | undefined;
  title: string;
  message: string;
  /** Where the issue is, as links to its nodes and edges. */
  place: ReactNode;
  /** Paragraphs are parted by a line break. */
  meaning: string;
  /** Absent while a rule states its whole explanation as one text. */
  howToFix?: string | undefined;
  /** The button that previews the fix, where the rule has one. */
  fix?: ReactNode;
  /** A press at the right of the title bar. */
  titleAction?: ReactNode;
}

interface ParagraphsProps {
  heading: string;
  text: string;
}

/**
 * What an issue says about itself: the level in the title bar, the claim and its place, what it
 * means and how to fix it. The caller gives the surface, 384 px wide.
 */
export function IssueExplanation({
  severity,
  ruleSeverity,
  title,
  message,
  place,
  meaning,
  howToFix,
  fix,
  titleAction,
}: IssueExplanationProps) {
  const tone = SEVERITY_COLOUR[severity];
  const icon = <StatusIcon aria-hidden severity={severity} />;

  return (
    <>
      <PanelCardHeader tone={tone} icon={icon}>
        <IssueTitle title={title} severity={severity} ruleSeverity={ruleSeverity} />
        {titleAction && <span className="-my-1 ml-auto flex">{titleAction}</span>}
      </PanelCardHeader>
      <PanelCardBody>
        <p>{message}</p>
        <div>{place}</div>
        <div className="flex flex-col gap-3 border-t border-border pt-3">
          <Paragraphs heading="What it means" text={meaning} />
          {howToFix !== undefined && <Paragraphs heading="How to fix it" text={howToFix} />}
        </div>
        {fix && <div className="flex justify-end pt-1">{fix}</div>}
      </PanelCardBody>
    </>
  );
}

function Paragraphs({ heading, text }: ParagraphsProps) {
  const paragraphs = text.split("\n").filter((paragraph) => paragraph.trim() !== "");

  return (
    <section className="flex flex-col gap-1">
      <h3 className="font-semibold text-foreground">{heading}</h3>
      {paragraphs.map((paragraph) => (
        <p key={paragraph} className="text-muted-foreground">
          {paragraph}
        </p>
      ))}
    </section>
  );
}
