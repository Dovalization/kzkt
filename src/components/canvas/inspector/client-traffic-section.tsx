"use client";

import { useId } from "react";

import {
  toSimpleWorkload,
  withClientReadWritePair,
  withClientWriteShare,
  withRps,
} from "kzkt/simulation/workload";
import { Activity } from "lucide-react";

import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/components/ui/section-heading";

import { useDesign, useDesignStore } from "../design-provider";
import { useInteractionStore } from "../interaction-provider";
import { useScenario, useSolveInput } from "../solution-provider";
import { BaseRateInput } from "./base-rate-input";
import { ReadWriteSlider } from "./read-write-slider";

interface ClientTrafficSectionProps {
  nodeId: string;
}

/**
 * What a client sends: the base rate and its reads/writes split when the traffic enters only
 * here, a link to the traffic strip when it enters at more than one node, and an action to start
 * sending when it sends nothing.
 */
export function ClientTrafficSection({ nodeId }: ClientTrafficSectionProps) {
  const store = useDesignStore();
  const interaction = useInteractionStore();
  const scenario = useScenario();
  const baseRateId = useId();
  const isLocked = scenario !== undefined;
  // The document's workload while it is yours to edit, so a lagging reply cannot resync a field to
  // a figure typed a moment ago. A scenario's workload is the one `solve()` reads.
  const stored = useDesign((state) => state.workload);
  const { workload: solved } = useSolveInput();
  const workload = isLocked ? solved : stored;

  const isSendingNothing = workload.requestClasses.every(
    (requestClass) => requestClass.entryNodeId !== nodeId,
  );
  const isEnteringElsewhere = workload.requestClasses.some(
    (requestClass) => requestClass.entryNodeId !== nodeId,
  );
  const split = toSimpleWorkload(workload);

  const writeRate = (rps: number): void => {
    store.getState().setWorkload(withRps(store.getState().workload, rps));
  };
  const writeShare = (share: number): void => {
    store.getState().setWorkload(withClientWriteShare(store.getState().workload, nodeId, share));
  };
  // The new pair copies the split that the strip shows, and is all reads when it shows none.
  const sendFromClient = (): void => {
    const current = store.getState().workload;
    const copiedWriteShare = toSimpleWorkload(current)?.writeShare ?? 0;
    store.getState().setWorkload(withClientReadWritePair(current, nodeId, copiedWriteShare));
  };
  const openTrafficStrip = (): void => {
    interaction.getState().setTrafficStripOpen(true);
  };

  return (
    <section className="flex flex-col gap-3 p-4">
      <SectionHeading>Traffic</SectionHeading>
      {isLocked && (
        <p className="text-sm leading-snug text-muted-foreground">
          Fixed by <span className="text-foreground">{scenario.title}</span>
        </p>
      )}
      {isSendingNothing && (
        <>
          <p className="text-sm text-muted-foreground">Sends nothing.</p>
          <Button
            variant="outline"
            className="self-start"
            disabled={isLocked}
            onClick={sendFromClient}
          >
            Send requests from it
          </Button>
        </>
      )}
      {!isSendingNothing && isEnteringElsewhere && (
        <p className="text-sm leading-relaxed text-muted-foreground">
          Requests enter at more than one node, so the traffic strip sets their rate and split.
        </p>
      )}
      {!isSendingNothing && !isEnteringElsewhere && (
        <>
          <div className="flex flex-col gap-1">
            <label htmlFor={baseRateId} className="text-sm text-muted-foreground">
              Base rate
            </label>
            <BaseRateInput
              id={baseRateId}
              workload={workload}
              disabled={isLocked}
              onRateChange={writeRate}
            />
            <span className="text-xs text-muted-foreground-subtle">
              Before the traffic multiplier.
            </span>
          </div>
          {split && (
            <ReadWriteSlider
              writeShare={split.writeShare}
              disabled={isLocked}
              onWriteShareChange={writeShare}
            />
          )}
        </>
      )}
      <Button variant="outline" size="sm" className="self-start" onClick={openTrafficStrip}>
        <Activity aria-hidden />
        Open the traffic strip
      </Button>
    </section>
  );
}
