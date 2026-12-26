import { fireEvent, render, screen } from "@testing-library/react";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { IssuesPanel } from "@/components/canvas/issues-panel";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "kzkt/design/design";

/**
 * The behaviour the gate leans on, carried over from the popover this replaced.
 *
 * A withheld scenario and a clean design have to be INDISTINGUISHABLE, which is
 * what lets withholding be one change at the provider instead of a mode every
 * surface has to know about. The popover satisfied it by rendering `null`; this
 * panel cannot — a tab that vanishes is a tab you cannot find — so it satisfies
 * it by saying the same sentence in both cases. The property is the same and
 * the mechanism is not, which is exactly why the assertion had to move rather
 * than be deleted with the file.
 */

const SCENARIO_ID = FIXTURE_SCENARIO_ID;

const scenarioOrThrow = () => {
  const scenario = buildScenarioRegistry().get(SCENARIO_ID);
  if (!scenario) throw new Error(`the corpus should carry \`${SCENARIO_ID}\``);
  return scenario;
};

/** The checkout starter with its scenario tag removed — a draft of the same shape. */
const asDraftScene = (overrides: Partial<Design> = {}): CanvasScene => {
  const scenario = scenarioOrThrow();
  const design: Design = {
    ...buildScenarioStarterDesign(scenario),
    scenarioId: undefined,
    ...overrides,
  };

  return { name: "design", design: { id: "design-id", design, workload: scenario.workload } };
};

const mount = (scene: CanvasScene) =>
  render(
    <CanvasProviders scene={scene}>
      <IssuesPanel />
    </CanvasProviders>,
  );

/** Opens the line that says how many calls the retried ones are. */
const openSubjects = () => {
  fireEvent.click(screen.getByRole("button", { name: /^\d+ calls: retries/ }));
};

describe("the issues panel", () => {
  /*
   * **Reversed 2026-08-25, and the previous behaviour was deliberate.** This
   * test read "says the same thing for a withheld scenario as for a clean
   * design", and its comment made the intent explicit: no consumer learns that
   * a withheld mode exists.
   *
   * The reason it did not survive is the rest of the gate. Withholding was
   * never a blackout — `findings-gate.ts` keeps the objectives grading live and
   * the faces showing utilisation, precisely so "you can see the store is at
   * 320%". A user already knows something is wrong. Hiding the gate therefore
   * bought no mystery and cost a false sentence: "no rule fired against this
   * design", said to somebody looking at 318% and 0/2 objectives, is read as
   * evidence the ruleset is weak — in the one place the exercise is teaching
   * the opposite.
   */
  it("says issues are hidden, rather than that there are none", () => {
    mount({
      name: "scenario",
      scenarioId: SCENARIO_ID,
      attempt: { kind: "account", accountId: "test-account" },
    });

    expect(screen.getByText(/issues are hidden in a scenario/i)).toBeInTheDocument();
    expect(screen.queryByText(/no rule fired/i)).not.toBeInTheDocument();
  });

  it("still says there are none when there genuinely are none", () => {
    // The other half, and the reason this is two tests: one empty list, two
    // meanings, and the panel has to keep telling them apart.
    mount(asDraftScene({ edges: [] }));

    expect(screen.getByText(/no issues at the current traffic/i)).toBeInTheDocument();
    expect(screen.queryByText(/issues are hidden/i)).not.toBeInTheDocument();
  });

  it("names a finding by the rule's own title", () => {
    mount(asDraftScene());

    // From the registry, not a string this app composes — so a panel that lost
    // its connection to the corpus would fail here. Once: the starter retries
    // two calls without a timeout, and that is one finding.
    expect(screen.getAllByText("Retries with no timeout")).toHaveLength(1);
  });

  it("offers the reason of the rule and keeps its id out of the row", () => {
    mount(asDraftScene());

    expect(screen.queryByText("(retry.without-timeout)")).toBeNull();
    expect(screen.getAllByRole("button", { name: /^Why / })).toHaveLength(2);
  });

  it("says how many calls an issue is on, and opens to a link to each", () => {
    mount(asDraftScene());

    expect(screen.queryByRole("button", { name: "Checkout API to Order ledger" })).toBeNull();
    openSubjects();

    // Each subject is a link named by its display name, so an edge is its two ends, and the
    // ends are the nodes' OWN labels rather than their ids or their components' names.
    expect(
      screen.getByRole("button", { name: "Checkout API to Order records" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Checkout API to Order ledger" }),
    ).toBeInTheDocument();
  });

  it("names the one node of an issue beside its title, with nothing to open", () => {
    const starter = buildScenarioStarterDesign(scenarioOrThrow());
    mount(asDraftScene({ edges: starter.edges.filter((edge) => edge.to.nodeId !== "records") }));

    expect(
      screen.getByRole("button", { name: "Checkout API to Order ledger" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^\d+ calls: retries/ })).toBeNull();
  });

  it("tells an edge from another with the same ends by what it carries, muted and on one line", () => {
    const starter = buildScenarioStarterDesign(scenarioOrThrow());
    const sameEnds = {
      id: "orders-ledger-again",
      from: { nodeId: "orders" },
      to: { nodeId: "ledger" },
      mode: "sync" as const,
      fanout: 1,
    };
    mount(asDraftScene({ edges: [...starter.edges, sameEnds] }));
    openSubjects();

    expect(
      screen.getByRole("button", { name: "Checkout API to Order ledger · Orders" }),
    ).toBeInTheDocument();
    const qualifier = screen.getByText("· Orders");
    expect(qualifier).toHaveClass("text-muted-foreground", "whitespace-nowrap");
    expect(screen.queryByText(/record the sale/)).toBeNull();
  });
});
