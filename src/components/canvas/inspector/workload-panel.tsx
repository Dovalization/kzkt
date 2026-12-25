"use client";
import { useCallback, useRef, useState } from "react";

import { getNodeDisplayName } from "kzkt/design/display-name";
import {
  toSimpleWorkload,
  withClientWriteShare,
  withFixedRequestClassAdded,
  withRequestClassAdded,
  withRequestClassRemoved,
  withSharesFilled,
} from "kzkt/simulation/workload";
import { ChevronDown, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { OptionText } from "@/components/ui/option-text";
import { PanelCardFooter } from "@/components/ui/panel";

import { useDesign, useDesignStore } from "../design-provider";
import { components } from "../registry";
import { useScenario } from "../solution-provider";
import { buildRequestClassId } from "./build-request-class-id";
import { ReadWriteSlider } from "./read-write-slider";
import { RequestsTable } from "./requests-table";
import { ScenarioWorkloadPanel } from "./scenario-workload-panel";

import type { WorkloadInput } from "kzkt/simulation/workload";

export const ASSUMED_RATE_NOTE =
  "The import chose this rate. A manifest states none. Type the rate of your system.";

const ADD_KINDS = [
  { value: "share", label: "Share of the base rate", help: "Counts towards the 100%." },
  {
    value: "fixed",
    label: "Fixed rate",
    help: "Comes on top. The traffic slider does not change it.",
  },
] as const;

type AddedKind = (typeof ADD_KINDS)[number]["value"];

/** The one button at the foot of the panel. */
const FOOT = "border-t border-border p-3";

/**
 * One read and one write, each a share, at one entry point: what the slider over the table can
 * move. A file can carry shares that do not fill the base rate, so the split is of what they carry
 * until a first edit.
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
  const [addedId, setAddedId] = useState<string>();
  const isAddingRef = useRef(false);
  const handleAddedFocused = useCallback(() => {
    setAddedId(undefined);
  }, []);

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
      <div className="flex w-96 flex-col gap-4 px-3 py-4">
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
    commit(withSharesFilled(withClientWriteShare(current, currentSplit.source, share)));
  };

  // The table is never left for the slider while it is open: a split that stops being simple in the
  // middle of an edit must not change the panel under the pointer.
  if (simple && !isSplitFurther) {
    return (
      <div className="flex w-96 flex-col">
        <div className="px-3 py-4">
          <ReadWriteSlider
            writeShare={simple.writeShare}
            disabled={false}
            onWriteShareChange={writeShare}
          />
        </div>
        <div className={FOOT}>
          <Button
            variant="outline"
            onClick={() => {
              setSplitFurther(true);
            }}
            className="gap-1.5 font-normal"
          >
            <Plus aria-hidden />
            Split further
          </Button>
        </div>
      </div>
    );
  }

  const removeRequestClass = (id: string) => {
    commit(withRequestClassRemoved(workload, id));
  };

  const addRequestClass = (kind: AddedKind) => {
    // Entering where the first request enters, else at the first node, never at nothing: a request
    // whose `entryNodeId` names no node injects no traffic, which reads as a broken solver.
    const source = workload.requestClasses[0]?.entryNodeId ?? nodes[0]?.id;
    if (!source) return;

    const id = buildRequestClassId(workload.requestClasses);
    const added = { id, label: "New request", entryNodeId: source };
    const add = kind === "fixed" ? withFixedRequestClassAdded : withRequestClassAdded;
    // The focus goes to the name of the new row and not back to the button.
    isAddingRef.current = true;
    commit(add(workload, added));
    setAddedId(id);
    setSplitFurther(true);
    setCopiedFromLabel(workload.requestClasses[0]?.label);
  };

  const handleMenuFocus = (): boolean => {
    const isAdding = isAddingRef.current;
    isAddingRef.current = false;
    return !isAdding;
  };

  return (
    <div className="flex w-[30rem] flex-col">
      {pairSplit && (
        <div className="border-b border-border px-3 py-4">
          <ReadWriteSlider
            writeShare={pairSplit.writeShare}
            disabled={false}
            onWriteShareChange={writeShare}
          />
        </div>
      )}
      {workload.requestClasses.length === 0 ? (
        <p className="px-3 py-4 text-sm leading-relaxed text-muted-foreground">
          No requests, so nothing enters the graph and every node reads idle. Add one to put traffic
          back on the board.
        </p>
      ) : (
        <RequestsTable
          workload={workload}
          entryOptions={entryOptions}
          addedId={addedId}
          onAddedFocused={handleAddedFocused}
          onCommit={commit}
          onRemove={removeRequestClass}
        />
      )}
      <div className={FOOT}>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="outline" className="gap-1.5 font-normal" />}
          >
            <Plus aria-hidden />
            Add a request
            <ChevronDown aria-hidden className="size-3.5 shrink-0" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-auto" finalFocus={handleMenuFocus}>
            {ADD_KINDS.map((kind) => (
              <DropdownMenuItem
                key={kind.value}
                onClick={() => {
                  addRequestClass(kind.value);
                }}
              >
                <OptionText label={kind.label} help={kind.help} />
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {copiedFromLabel !== undefined && (
        <PanelCardFooter>
          A new request starts with the settings of {copiedFromLabel} on every connection.
        </PanelCardFooter>
      )}
    </div>
  );
}
