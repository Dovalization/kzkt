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

import { useDesign, useDesignStore } from "../design-provider";
import { useInteractionStore } from "../interaction-provider";
import { useScenario, useSolveInput } from "../solution-provider";
import { BaseRateInput } from "./base-rate-input";
import { ReadWriteRange, Share } from "./read-write-slider";
import { SettingGrid, SettingGroup, SettingLine } from "./setting-line";

import type { LineAbout } from "./setting-line";

interface ClientTrafficSectionProps {
  nodeId: string;
}

const BASE_RATE_ABOUT: readonly LineAbout[] = [
  {
    name: "Base rate",
    help: "What this client sends before the traffic multiplier, which the traffic strip holds.",
  },
];

const SPLIT_ABOUT: readonly LineAbout[] = [
  {
    name: "Reads / writes",
    help: "The share of this client's requests that are reads, and writes.",
  },
];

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
  const splitId = useId();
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

  const writePercent = Math.round((split?.writeShare ?? 0) * 100);
  const openStripButton = (
    <Button variant="outline" size="sm" onClick={openTrafficStrip}>
      <Activity aria-hidden data-icon="inline-start" />
      Open the traffic strip
    </Button>
  );

  return (
    <SettingGroup heading="Traffic" action={openStripButton}>
      {isLocked && (
        <p className="text-sm leading-snug text-muted-foreground">
          Fixed by <span className="text-foreground">{scenario.title}</span>
        </p>
      )}
      {isSendingNothing && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-muted-foreground">Sends nothing.</span>
          <Button variant="outline" size="sm" disabled={isLocked} onClick={sendFromClient}>
            Send requests from it
          </Button>
        </div>
      )}
      {!isSendingNothing && isEnteringElsewhere && (
        <p className="text-sm leading-relaxed text-muted-foreground">
          Requests enter at more than one node, so the traffic strip sets their rate and split.
        </p>
      )}
      {!isSendingNothing && !isEnteringElsewhere && (
        <SettingGrid columns={6}>
          <SettingLine
            label="Base rate"
            htmlFor={baseRateId}
            about={BASE_RATE_ABOUT}
            labelPlacement="above"
            columnClassName="col-span-2"
          >
            <BaseRateInput
              id={baseRateId}
              workload={workload}
              disabled={isLocked}
              onRateChange={writeRate}
            />
          </SettingLine>
          {split && (
            <SettingLine
              label="Reads / writes"
              htmlFor={splitId}
              about={SPLIT_ABOUT}
              labelPlacement="above"
              columnClassName="col-span-4"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <ReadWriteRange
                  id={splitId}
                  writeShare={split.writeShare}
                  disabled={isLocked}
                  onWriteShareChange={writeShare}
                />
                <span className="flex justify-between text-xs">
                  <Share kind="read" percent={100 - writePercent} />
                  <Share kind="write" percent={writePercent} />
                </span>
              </span>
            </SettingLine>
          )}
        </SettingGrid>
      )}
    </SettingGroup>
  );
}
