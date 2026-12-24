"use client";
import { useState } from "react";

import { getNodeDisplayName } from "kzkt/design/display-name";
import {
  toSimpleWorkload,
  withClientWriteShare,
  withRequestClassAdded,
} from "kzkt/simulation/workload";
import { Lightbulb, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";

import { useDesign, useDesignStore } from "../design-provider";
import { components } from "../registry";
import { useScenario } from "../solution-provider";
import { buildRequestClassId } from "./build-request-class-id";
import { ReadWriteSlider } from "./read-write-slider";
import { RequestsTable } from "./requests-table";
import { ScenarioWorkloadPanel } from "./scenario-workload-panel";

import type { RequestClass, WorkloadInput } from "kzkt/simulation/workload";

export const ASSUMED_RATE_NOTE =
  "The import chose this rate. A manifest states none. Type the rate of your system.";

/** A row of its own at the foot of the panel, which does one thing. */
const FOOT_BUTTON = "w-full justify-start gap-2 rounded-none border-t border-border px-4 py-5";

/**
 * One read and one write, each a share, at one entry point: what the slider over the table can
 * move. The shares need not add up to 100 %, so the slider stays while a person types them.
 */
const toPairSplit = (workload: WorkloadInput) => {
  const { requestClasses } = workload;
  if (requestClasses.length !== 2) return undefined;
  const shares = requestClasses.flatMap((each) =>
    "share" in each.traffic ? [each.traffic.share] : [],
  );
  const total = shares.reduce((sum, share) => sum + share, 0);
  if (shares.length !== 2 || total <= 0) return undefined;
  return toSimpleWorkload({
    ...workload,
    requestClasses: requestClasses.map((each) =>
      "share" in each.traffic ? { ...each, traffic: { share: each.traffic.share / total } } : each,
    ),
  });
};

/**
 * The requests of the workload: the split of reads and writes while that is all there is, and the
 * table of each request once a person splits further or the workload says more than a split.
 */
export function WorkloadPanel() {
  const store = useDesignStore();
  const workload = useDesign((state) => state.workload);
  // `design.nodes` and not `design`: the node list is a stable reference across a
  // drag, so this panel re-renders when someone adds or renames a node rather
  // than on every frame of a move.
  const nodes = useDesign((state) => state.design.nodes);
  const [isSplitFurther, setSplitFurther] = useState(false);
  // The request whose settings the last one added took, said in the strip until the panel closes.
  const [copiedFromLabel, setCopiedFromLabel] = useState<string>();

  const entryOptions = nodes.map((node) => ({
    value: node.id,
    label: getNodeDisplayName(node.id, { nodes }, components),
  }));

  // A scenario's workload wins over whatever the store has, the same way it
  // wins for `solve()` — both read `useScenario()`, the one place that
  // question gets asked. Editing it here would change nothing solve() reads,
  // so there is nothing here to edit while it is set.
  const scenario = useScenario();
  if (scenario) {
    const scenarioSplit = toSimpleWorkload(scenario.workload);
    return (
      <div className="flex w-96 flex-col gap-4 p-4">
        {scenarioSplit && (
          <ReadWriteSlider
            writeShare={scenarioSplit.writeShare}
            disabled
            onWriteShareChange={() => undefined}
          />
        )}
        <ScenarioWorkloadPanel scenario={scenario} entryOptions={entryOptions} />
      </div>
    );
  }

  const commit = (next: WorkloadInput) => {
    store.getState().setWorkload(next);
  };

  const simple = toSimpleWorkload(workload);
  const pairSplit = toPairSplit(workload);

  // From the store at the moment of the write, so a lagging render cannot write back old classes.
  const writeShare = (share: number): void => {
    const current = store.getState().workload;
    const currentSplit = toPairSplit(current) ?? toSimpleWorkload(current);
    if (!currentSplit) return;
    commit(withClientWriteShare(current, currentSplit.source, share));
  };

  // The table is never left for the slider while it is open: a split that stops being simple in the
  // middle of an edit must not change the panel under the pointer.
  if (simple && !isSplitFurther) {
    return (
      <div className="flex w-96 flex-col">
        <div className="p-4">
          <ReadWriteSlider
            writeShare={simple.writeShare}
            disabled={false}
            onWriteShareChange={writeShare}
          />
        </div>
        <Button
          variant="ghost"
          onClick={() => {
            setSplitFurther(true);
          }}
          className={FOOT_BUTTON}
        >
          <Plus aria-hidden />
          Split further
        </Button>
      </div>
    );
  }

  const setRequestClassAt = (index: number, next: RequestClass) => {
    commit({
      ...workload,
      requestClasses: workload.requestClasses.map((each, at) => (at === index ? next : each)),
    });
  };

  const removeRequestClassAt = (index: number) => {
    commit({
      ...workload,
      requestClasses: workload.requestClasses.filter((_, at) => at !== index),
    });
  };

  const addRequestClass = () => {
    // Entering at the first node rather than at nothing. A request class whose
    // `entryNodeId` names no node injects no traffic at all, which reads as a
    // broken solver rather than an unfinished edit — and there is no
    // "finish configuring this" step anywhere else in this tool either.
    const source = nodes[0]?.id;
    if (!source) return;

    const id = buildRequestClassId(workload.requestClasses);
    commit(withRequestClassAdded(workload, { id, label: "New request", entryNodeId: source }));
    setSplitFurther(true);
    setCopiedFromLabel(workload.requestClasses[0]?.label);
  };

  return (
    <div className="flex w-[30rem] flex-col">
      {pairSplit && (
        <div className="border-b border-border p-4">
          <ReadWriteSlider
            writeShare={pairSplit.writeShare}
            disabled={false}
            onWriteShareChange={writeShare}
          />
        </div>
      )}
      {workload.requestClasses.length === 0 ? (
        <p className="p-4 text-sm leading-relaxed text-muted-foreground">
          No requests, so nothing enters the graph and every node reads idle. Add one to put traffic
          back on the board.
        </p>
      ) : (
        <RequestsTable
          requestClasses={workload.requestClasses}
          entryOptions={entryOptions}
          onChange={setRequestClassAt}
          onRemove={removeRequestClassAt}
        />
      )}
      <Button variant="ghost" onClick={addRequestClass} className={FOOT_BUTTON}>
        <Plus aria-hidden />
        Add a request
      </Button>
      {copiedFromLabel !== undefined && (
        <p className="flex items-start gap-2 bg-muted px-4 py-2 text-xs text-muted-foreground">
          <Lightbulb aria-hidden className="mt-px size-3.5 shrink-0" />A new request starts with the
          settings of {copiedFromLabel} on every connection.
        </p>
      )}
    </div>
  );
}
