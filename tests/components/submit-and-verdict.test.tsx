import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSeedDesign } from "kzkt/design/new-design";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useFindings } from "@/components/canvas/findings-provider";
import { ScenarioLog } from "@/components/canvas/scenario-log";

import { FIXTURE_SCENARIO } from "./scenario-fixture";

/**
 * The whole mechanic, end to end: withheld, submitted, revealed, closed again.
 *
 * `tests/verdict.test.ts` grades an attempt and `tests/db/attempts.db.test.ts`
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
 * (`docs/MILESTONE-9.md`) still computes and shows a verdict synchronously,
 * appending to `attempts` in memory, which is exactly the sequence this file
 * checks. Signed in, submitting goes through a Server Action this suite has
 * no session for, and every assertion below would be racing a promise that
 * resolves to `unauthorized()`.
 */
const mount = () =>
  render(
    <CanvasProviders scene={FIXTURE_SCENARIO} isSignedIn={false}>
      <ScenarioLog />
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

    // `checkout.fan-out` ships its retry finding in the starter, so this is the
    // concrete thing being handed over rather than an abstract count.
    expect(findingCount()).toBe("1");
  });

  it("scores the attempt against the scenario's own objectives", async () => {
    mount();
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Submit" }));

    expect(await screen.findByText("Attempt 1")).toBeInTheDocument();
    // Both SLOs pass at 1x — the starter looks fine until traffic goes up.
    expect(screen.getAllByText("2/2").length).toBeGreaterThan(0);
  });

  it("closes the gate again when a fresh attempt starts", async () => {
    mount();
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect(findingCount()).toBe("1");

    await userEvent.click(screen.getByRole("button", { name: /start a fresh attempt/i }));

    // The verdict survives — it is the record of what you scored — while the
    // findings go back behind the gate, so the next answer is yours.
    expect(findingCount()).toBe("0");
    expect(screen.getByText("Attempt 1")).toBeInTheDocument();
  });

  it("counts a second submission and compares it to the first", async () => {
    mount();
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Submit" }));
    await userEvent.click(screen.getByRole("button", { name: /start a fresh attempt/i }));
    await userEvent.click(screen.getByRole("button", { name: "Submit again" }));

    expect(await screen.findByText("Attempt 2")).toBeInTheDocument();
    expect(screen.getByText(/attempt 1 met|same as attempt 1/i)).toBeInTheDocument();
  });

  it("says nothing about attempts on a plain design", () => {
    render(
      <CanvasProviders
        scene={{ name: "design", design: { id: "x", design: createSeedDesign(() => "x") } }}
      >
        <ScenarioLog />
      </CanvasProviders>,
    );

    expect(screen.queryByRole("button", { name: "Submit" })).toBeNull();
  });
});
