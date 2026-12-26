import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildSeedDesign } from "kzkt/design/new-design";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign, useDesignStore } from "@/components/canvas/design-provider";
import { useFindings } from "@/components/canvas/findings-provider";
import { ScenarioPanel } from "@/components/canvas/scenario-panel";

import { FIXTURE_SCENARIO } from "./scenario-fixture";

/**
 * The whole mechanic, end to end: withheld, submitted, revealed, closed again.
 *
 * `tests/scenario/verdict.test.ts` grades an attempt and `tests/db/attempts.db.test.ts`
 * stores one; neither can say whether clicking the button does either, nor
 * whether the gate actually reopens. That is this file, and it is the only
 * place the milestone's "a second attempt shows both, and starting a fresh
 * attempt closes the gate again" is checked as a sequence rather than as
 * three properties.
 */

/** The findings that reached a consumer, so the gate is observed and not inferred. */
function FindingsProbe() {
  return <output data-testid="findings">{useFindings().length}</output>;
}

/**
 * `isSignedIn={false}` on purpose: this file is about the verdict/UI
 * sequencing a scenario runs on its own, not about persistence — that's
 * `tests/db/attempts.db.test.ts`'s job. The stateless-preview path
 * (Phase 9) still computes and shows a verdict synchronously,
 * appending to `attempts` in memory, which is exactly the sequence this file
 * checks. Signed in, submitting goes through a Server Action this suite has
 * no session for, and every assertion below would be racing a promise that
 * resolves to `unauthorized()`.
 */
const mount = () =>
  render(
    <CanvasProviders scene={FIXTURE_SCENARIO}>
      <ScenarioPanel />
      <FindingsProbe />
    </CanvasProviders>,
  );

const findingCount = () => screen.getByTestId("findings").textContent;
const open = () => userEvent.click(screen.getByRole("button", { name: /the checkout that/i }));

describe("submitting a scenario", () => {
  it("withholds until you submit, then reveals", async () => {
    mount();
    await open();

    expect(findingCount()).toBe("0");

    await userEvent.click(screen.getByRole("button", { name: "Submit" }));

    // `checkout.fan-out` ships its two timeout findings in the starter, so this is the
    // concrete thing being handed over rather than an abstract count.
    expect(findingCount()).toBe("2");
  });

  it("scores the attempt against the scenario's own objectives", async () => {
    mount();
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Submit" }));

    expect(await screen.findByText("Attempt 1")).toBeInTheDocument();
    // Both SLOs pass at 1x — the starter looks fine until traffic goes up.
    expect(screen.getAllByText("2/2").length).toBeGreaterThan(0);
  });

  it("closes the gate again when the findings are hidden", async () => {
    mount();
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect(findingCount()).toBe("2");

    await userEvent.click(screen.getByRole("button", { name: "Hide the findings" }));

    // The verdict survives — it is the record of what you scored — while the
    // findings go back behind the gate, so the next answer is yours.
    expect(findingCount()).toBe("0");
    expect(screen.getByText("Attempt 1")).toBeInTheDocument();
  });

  it("counts a second submission and compares it to the first", async () => {
    mount();
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Submit" }));
    await userEvent.click(screen.getByRole("button", { name: "Hide the findings" }));
    await userEvent.click(screen.getByRole("button", { name: "Submit again" }));

    expect(await screen.findByText("Attempt 2")).toBeInTheDocument();
    expect(screen.getByText(/attempt 1 met|same as attempt 1/i)).toBeInTheDocument();
  });

  it("says nothing about attempts on a plain design", () => {
    render(
      <CanvasProviders
        scene={{ name: "design", design: { id: "x", design: buildSeedDesign(() => "x") } }}
      >
        <ScenarioPanel />
      </CanvasProviders>,
    );

    expect(screen.queryByRole("button", { name: "Submit" })).toBeNull();
  });
});

/**
 * Starting over, which is a different thing from starting a fresh attempt.
 *
 * `hideFindings` re-hides the findings and leaves the board exactly as it was.
 * That difference was invisible until a scenario was reopened in a later visit:
 * `readAttempt` restores the saved design with no announcement, so a `hard`
 * starter can arrive as four of its eight nodes and read as the problem rather
 * than as your own earlier work. Nothing could get back to the authored
 * version without submitting first, because the reset only existed behind the
 * gate.
 */
describe("starting over", () => {
  /** Node ids, so a restored design is compared by what it holds. */
  function DesignProbe() {
    // `useDesign` and not `useDesignStore().getState()`: the latter reads once
    // and never re-renders, so the probe would report the design as it was at
    // mount whatever happened afterwards — and every assertion below would pass
    // against a stale string.
    const nodeIds = useDesign((state) => state.design.nodes.map((node) => node.id).join(","));
    return <output data-testid="nodes">{nodeIds}</output>;
  }

  /** Removes a node, so there is something for the reset to put back. */
  function BreakIt() {
    const store = useDesignStore();
    return (
      <button
        type="button"
        onClick={() => {
          const [first] = store.getState().design.nodes;
          if (first)
            store.getState().dispatch({ op: "removeNode", nodeId: first.id }, "removed it");
        }}
      >
        break it
      </button>
    );
  }

  const mountWithProbe = () =>
    render(
      <CanvasProviders scene={FIXTURE_SCENARIO}>
        <ScenarioPanel />
        <DesignProbe />
        <BreakIt />
      </CanvasProviders>,
    );

  it("puts the authored design back, and confirms before it does", async () => {
    mountWithProbe();
    await open();

    const authored = screen.getByTestId("nodes").textContent;
    expect(authored).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "break it" }));
    expect(screen.getByTestId("nodes").textContent).not.toBe(authored);

    // The confirm is the guard: `reseed` replaces the log wholesale, so there
    // is no undo behind this and a bare button would be a one-click discard.
    await userEvent.click(screen.getByRole("button", { name: "Reset to the starter" }));
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Reset to the starter" }),
    );

    expect(screen.getByTestId("nodes").textContent).toBe(authored);
  });

  it("closes the gate, so the findings are withheld again", async () => {
    mountWithProbe();
    await open();

    await userEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect(screen.getByRole("button", { name: "Hide the findings" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Reset to the starter" }));
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Reset to the starter" }),
    );

    expect(screen.getByRole("button", { name: "Submit again" })).toBeInTheDocument();
  });
});
