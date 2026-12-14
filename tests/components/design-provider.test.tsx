import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/ui/toast", () => ({ toast: { add: vi.fn() } }));
vi.mock("@/components/designs/save-as-file", () => ({ saveAsFile: vi.fn() }));

import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";
import { buildSeedDesign } from "kzkt/design/new-design";
import { useStore } from "zustand";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesignStore } from "@/components/canvas/design-provider";
import { saveAsFile } from "@/components/designs/save-as-file";
import { clearAttempt, readAttempt, writeAttempt } from "@/scenario/storage/attempt";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";

import type { AttemptHome } from "@/app/scenes";

describe("a scenario attempt in the store this browser shares", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await clearAttempt(FIXTURE_SCENARIO_ID);
  });

  function ScaleFirstNode() {
    const store = useDesignStore();
    const onClick = () => {
      const nodeId = store.getState().design.nodes[0]?.id ?? "";
      store.getState().dispatch({ op: "setReplicas", nodeId, replicas: 7 }, "scaled it to 7");
    };
    return <button onClick={onClick}>scale</button>;
  }

  function DesignTitle() {
    const title = useStore(useDesignStore(), (state) => state.design.title);
    return <p>{title}</p>;
  }

  const mountAttempt = (attempt: AttemptHome = { kind: "visitor" }) =>
    render(
      <CanvasProviders scene={{ name: "scenario", scenarioId: FIXTURE_SCENARIO_ID, attempt }}>
        <ScaleFirstNode />
        <DesignTitle />
      </CanvasProviders>,
    );

  it("keeps a visitor's edit, under the scenario", async () => {
    const { unmount } = mountAttempt();

    await userEvent.click(screen.getByRole("button", { name: "scale" }));
    unmount();

    await waitFor(async () => {
      const found = await readAttempt(FIXTURE_SCENARIO_ID);
      expect(found.kind === "read" && found.attempt.design.nodes[0]?.replicas).toBe(7);
    });
  });

  it("opens where this browser left it, for an account too", async () => {
    const design = buildSeedDesign(() => crypto.randomUUID(), "Where this browser left it");
    await writeAttempt(FIXTURE_SCENARIO_ID, { design, workload: undefined });

    mountAttempt({ kind: "account", accountId: "provider-shared" });

    expect(await screen.findByText("Where this browser left it")).toBeTruthy();
  });

  it("opens an account's attempt from before ADR-047, copied once to the shared store", async () => {
    const accountId = "provider-before-adr-047";
    const design = buildSeedDesign(() => crypto.randomUUID(), "Kept by the account");
    const { default: FS } = await import("@isomorphic-git/lightning-fs");
    const accountFs = new FS(`kzkt-attempts-${accountId}`).promises;
    await accountFs.writeFile(
      `/${FIXTURE_SCENARIO_ID}.design.yaml`,
      toDesignText(toDesignDocument(design, undefined)),
      "utf8",
    );
    await accountFs.flush();

    const { unmount } = mountAttempt({ kind: "account", accountId });
    expect(await screen.findByText("Kept by the account")).toBeTruthy();
    unmount();

    // Cleared in the shared store, the attempt does not come back from the old one.
    await clearAttempt(FIXTURE_SCENARIO_ID);
    mountAttempt({ kind: "account", accountId });
    // Long enough for the copy check and the read to land, which is all the mount does.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(screen.queryByText("Kept by the account")).toBeNull();
    expect(await readAttempt(FIXTURE_SCENARIO_ID)).toEqual({ kind: "none" });
  });

  describe("an attempt this build cannot read", () => {
    const UNREADABLE_TEXT = "schema: sdc/design@1\n";

    const writeUnreadable = async () => {
      const { default: FS } = await import("@isomorphic-git/lightning-fs");
      const sharedFs = new FS("kzkt-shared-attempts").promises;
      await sharedFs.writeFile(`/${FIXTURE_SCENARIO_ID}.design.yaml`, UNREADABLE_TEXT, "utf8");
      await sharedFs.flush();
    };

    const readStoredText = async () => {
      const { default: FS } = await import("@isomorphic-git/lightning-fs");
      const sharedFs = new FS("kzkt-shared-attempts").promises;
      return sharedFs
        .readFile(`/${FIXTURE_SCENARIO_ID}.design.yaml`, "utf8")
        .catch(() => undefined);
    };

    it("says why, and offers the stored bytes as a file", async () => {
      await writeUnreadable();
      mountAttempt();

      const dialog = await screen.findByRole("dialog");
      expect(
        within(dialog).getByText("Your saved work on this scenario could not be read"),
      ).toBeVisible();
      expect(within(dialog).getByText(/from before kzkt\/design@1/)).toBeVisible();

      await userEvent.click(within(dialog).getByRole("button", { name: "Download the file" }));
      expect(saveAsFile).toHaveBeenCalledWith(
        UNREADABLE_TEXT,
        `${FIXTURE_SCENARIO_ID}.design.yaml`,
      );
    });

    it("writes nothing over the file until the person starts again", async () => {
      await writeUnreadable();
      mountAttempt();
      const dialog = await screen.findByRole("dialog");

      // The dialog is modal, so the click reaches the board only past it, as a script would.
      fireEvent.click(screen.getByRole("button", { name: "scale", hidden: true }));
      await new Promise((resolve) => setTimeout(resolve, 700));
      expect(await readStoredText()).toBe(UNREADABLE_TEXT);

      await userEvent.click(within(dialog).getByRole("button", { name: "Start again" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
      expect(await readAttempt(FIXTURE_SCENARIO_ID)).toEqual({ kind: "none" });

      await userEvent.click(screen.getByRole("button", { name: "scale" }));
      await waitFor(async () => {
        const found = await readAttempt(FIXTURE_SCENARIO_ID);
        expect(found.kind === "read" && found.attempt.design.nodes[0]?.replicas).toBe(7);
      });
    });
  });
});
