import { createRef } from "react";

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = {
  push: () => {},
  replace: () => {},
  refresh: () => {},
  back: () => {},
  forward: () => {},
  prefetch: () => {},
};

// One router for the life of the page, as in `design-home.test.tsx`.
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const moveFile = vi.hoisted(() => vi.fn());
vi.mock("@/workspace/storage/working-tree", async (importOriginal) => {
  const actual = await importOriginal<typeof WorkingTree>();
  moveFile.mockImplementation(actual.moveFile);
  return { ...actual, moveFile };
});

import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { buildDesignFile } from "@/components/canvas/design-file";
import { DesignLocationProvider } from "@/components/canvas/design-location";
import { useDesign } from "@/components/canvas/design-provider";
import { TitleAndLocationDialog } from "@/components/canvas/title-and-location-dialog";
import { DESIGN_NAME_WORDS, titleFromName } from "@/design/design-name";
import { REDUCED_MOTION_QUERY } from "@/shared/lib/motion";
import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";
import { SHARED_WORKSPACE_ID, toAccountWorkspaceId } from "@/workspace/workspace";

import type { RepositoryHome } from "@/app/scenes";
import type { LocalStore } from "@/workspace/local-store";
import type * as WorkingTree from "@/workspace/storage/working-tree";

const StoredTitle = () => (
  <output aria-label="stored title">{useDesign((state) => state.design.title)}</output>
);

const MINE: LocalStore = { workspaceId: toAccountWorkspaceId("5151"), addressSegment: "ada" };

const openDialog = async (
  name: string,
  { workspaceId, accountStore }: { workspaceId: string; accountStore: LocalStore | undefined },
) => {
  const design = { ...buildSeedDesign(() => crypto.randomUUID()), title: name };
  const workload = buildDefaultWorkload(design.nodes[0]?.id ?? "");
  const home: RepositoryHome = {
    repositoryId: `local-${name}`,
    workspaceId,
    designPath: `${name}.design.yaml`,
    author: { name: "Ada", email: "ada@example.com" },
  };
  await initRepository(home.workspaceId, home.repositoryId);
  await writeFile(
    home.workspaceId,
    home.repositoryId,
    home.designPath,
    buildDesignFile(design, workload),
  );
  const onOpenChange = vi.fn();
  render(
    <DesignLocationProvider accountStore={accountStore}>
      <CanvasProviders
        scene={{ name: "design", design: { id: name, design, workload, repository: home } }}
      >
        <TitleAndLocationDialog title={name} isOpen onOpenChange={onOpenChange} />
        <StoredTitle />
      </CanvasProviders>
    </DesignLocationProvider>,
  );
  await screen.findByRole("dialog", { name: "Title and location" });
  return { onOpenChange };
};

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  window.history.replaceState(null, "", "/designs/local/public/x");
});

describe("the title and location dialog", () => {
  it("gives the focus back to the control that opened it", async () => {
    const design = buildSeedDesign(() => crypto.randomUUID());
    const workload = buildDefaultWorkload(design.nodes[0]?.id ?? "");
    const openerRef = createRef<HTMLButtonElement>();
    const draw = (isOpen: boolean) => (
      <DesignLocationProvider accountStore={undefined}>
        <CanvasProviders scene={{ name: "design", design: { id: "focus", design, workload } }}>
          <button type="button">Why is this so slow?</button>
          <button type="button" ref={openerRef}>
            The title
          </button>
          <TitleAndLocationDialog
            title="The title"
            isOpen={isOpen}
            onOpenChange={() => undefined}
            openerRef={openerRef}
          />
        </CanvasProviders>
      </DesignLocationProvider>
    );
    const view = render(draw(false));
    // The last control that had the focus, which is not the one that opened it.
    screen.getByRole("button", { name: "Why is this so slow?" }).focus();
    view.rerender(draw(true));
    await screen.findByRole("dialog", { name: "Title and location" });
    view.rerender(draw(false));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "The title" })).toHaveFocus();
    });
  });

  it("tells a visitor where the design is kept, with a sign-in link and no choice", async () => {
    await openDialog("visited", { workspaceId: SHARED_WORKSPACE_ID, accountStore: undefined });

    expect(screen.getByText(/Kept in this browser/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/sign-in?callbackUrl=%2Fdesigns%2Flocal%2Fpublic%2Fx",
    );
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByText(/Address:/)).toBeNull();
  });

  it("offers no move out of My local designs", async () => {
    await openDialog("mine", { workspaceId: MINE.workspaceId, accountStore: MINE });

    expect(screen.getByText(/Kept in: My local designs/)).toBeVisible();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("button", { name: "Move" })).toBeNull();
  });

  it("offers a move or a copy of a shared design to My local designs", async () => {
    await openDialog("shared", { workspaceId: SHARED_WORKSPACE_ID, accountStore: MINE });
    expect(screen.getByRole("button", { name: "Save" })).toBeVisible();

    await userEvent.click(screen.getByRole("radio", { name: /^My local designs/ }));
    await userEvent.clear(screen.getByRole("textbox", { name: "Title" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Title" }), "Payments Flow");

    expect(screen.getByRole("button", { name: "Move" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Save a copy" })).toBeVisible();
  });

  it("lists both places as rows, each with what it means, and the arrows choose between them", async () => {
    await openDialog("rows", { workspaceId: SHARED_WORKSPACE_ID, accountStore: MINE });
    const shared = screen.getByRole("radio", { name: /^Shared in this browser/ });
    const mine = screen.getByRole("radio", { name: /^My local designs/ });

    expect(shared).toHaveAccessibleName(/Anybody who uses this browser profile can open it/);
    expect(mine).toHaveAccessibleName(/Encrypted, and opens only when you are signed in/);
    expect(shared).toBeChecked();

    shared.focus();
    await userEvent.keyboard("{ArrowDown}");

    expect(mine).toBeChecked();
    expect(mine).toHaveFocus();
    expect(screen.getByRole("button", { name: "Move" })).toBeVisible();
  });

  it("changes nothing on Keep", async () => {
    const { onOpenChange } = await openDialog("kept", {
      workspaceId: SHARED_WORKSPACE_ID,
      accountStore: undefined,
    });
    await userEvent.type(screen.getByRole("textbox", { name: "Title" }), " more");

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
    expect(window.location.pathname).toBe("/designs/local/public/x");
  });

  const barTone = () =>
    screen
      .getByRole("dialog")
      .querySelector("[data-slot=dialog-header]")
      ?.getAttribute("data-tone");

  const saveAs = async (title: string) => {
    const field = screen.getByRole("textbox", { name: "Title" });
    await userEvent.clear(field);
    if (title !== "") await userEvent.type(field, title);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
  };

  it("keeps its title bar neutral where only the field is wrong", async () => {
    await openDialog("unnamed", { workspaceId: SHARED_WORKSPACE_ID, accountStore: undefined });

    await saveAs("");

    expect(await screen.findByRole("alert")).toHaveTextContent("A design needs a title.");
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveAccessibleDescription(
      "A design needs a title.",
    );
    expect(barTone()).toBe("neutral");
  });

  it("says above its buttons why the design could not be renamed, and can be tried again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // The address names the design, so a rename moves its file.
    window.history.replaceState(null, "", "/designs/local/public/stuck");
    await openDialog("stuck", { workspaceId: SHARED_WORKSPACE_ID, accountStore: undefined });
    moveFile.mockRejectedValueOnce(new Error("The disk is full."));

    await saveAs("unstuck");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not rename the design");
    expect(alert).toHaveTextContent("The disk is full.");
    expect(barTone()).toBe("neutral");
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("stays open while it saves", async () => {
    window.history.replaceState(null, "", "/designs/local/public/slow");
    const { onOpenChange } = await openDialog("slow", {
      workspaceId: SHARED_WORKSPACE_ID,
      accountStore: undefined,
    });
    const move: { fail: (error: Error) => void } = { fail: () => {} };
    moveFile.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          move.fail = reject;
        }),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});

    await saveAs("slower");
    await waitFor(() => {
      expect(moveFile).toHaveBeenCalled();
    });
    await userEvent.keyboard("{Escape}");
    expect(onOpenChange).not.toHaveBeenCalled();

    move.fail(new Error("The disk is full."));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not rename the design");
  });

  it("can be used again where the browser cannot tell if the name is free", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    window.history.replaceState(null, "", "/designs/local/public/asked");
    await openDialog("asked", { workspaceId: SHARED_WORKSPACE_ID, accountStore: undefined });
    const disk = getWorkspaceFilesystem(SHARED_WORKSPACE_ID).promises;
    const refusal = vi.spyOn(disk, "readdir").mockRejectedValue(new Error("It is closed."));

    await saveAs("answered");

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save the change");
    refusal.mockRestore();
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("puts a name that My local designs has under the field, before it changes anything", async () => {
    await initRepository(MINE.workspaceId, "local-other");
    await writeFile(MINE.workspaceId, "local-other", "twice.design.yaml", "title: twice\n");
    await openDialog("twice", { workspaceId: SHARED_WORKSPACE_ID, accountStore: MINE });

    await userEvent.click(screen.getByRole("radio", { name: /^My local designs/ }));
    await userEvent.click(screen.getByRole("button", { name: "Move" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "There is already a design called twice in My local designs.",
    );
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveAccessibleDescription(
      /already a design called twice/,
    );
  });

  describe("the Regenerate name button", () => {
    const firstName = `${DESIGN_NAME_WORDS.adjectives[0]}-${DESIGN_NAME_WORDS.nouns[0]}`;

    const seedTakenName = async (name: string) => {
      await initRepository(SHARED_WORKSPACE_ID, `local-${name}`);
      const design = { ...buildSeedDesign(() => crypto.randomUUID()), title: name };
      await writeFile(
        SHARED_WORKSPACE_ID,
        `local-${name}`,
        `${name}.design.yaml`,
        buildDesignFile(design, buildDefaultWorkload(design.nodes[0]?.id ?? "")),
      );
    };

    it("is named Regenerate name, and is there for every design", async () => {
      await openDialog("named", { workspaceId: SHARED_WORKSPACE_ID, accountStore: undefined });

      expect(screen.getByRole("button", { name: "Regenerate name" })).toBeVisible();
      expect(screen.getByRole("textbox", { name: "Title" })).toBeVisible();
    });

    it("draws a new title into the field on each click, never a taken name", async () => {
      vi.spyOn(Math, "random").mockReturnValue(0);
      await seedTakenName(firstName);
      await openDialog("dice-one", { workspaceId: SHARED_WORKSPACE_ID, accountStore: undefined });
      const field = screen.getByRole("textbox", { name: "Title" });
      const button = screen.getByRole("button", { name: "Regenerate name" });

      await userEvent.click(button);
      await waitFor(() => {
        expect(field).toHaveValue(titleFromName(`${firstName}-2`));
      });

      await userEvent.click(button);
      await waitFor(() => {
        expect(field).toHaveValue(titleFromName(`${firstName}-3`));
      });
    });

    it("draws against the store that is selected, so it never offers a name the Save would refuse", async () => {
      vi.spyOn(Math, "random").mockReturnValue(0.9999);
      const mineName = `${DESIGN_NAME_WORDS.adjectives.at(-1)}-${DESIGN_NAME_WORDS.nouns.at(-1)}`;
      await initRepository(MINE.workspaceId, `local-${mineName}`);
      const taken = { ...buildSeedDesign(() => crypto.randomUUID()), title: mineName };
      await writeFile(
        MINE.workspaceId,
        `local-${mineName}`,
        `${mineName}.design.yaml`,
        buildDesignFile(taken, buildDefaultWorkload(taken.nodes[0]?.id ?? "")),
      );
      await openDialog("dice-three", { workspaceId: SHARED_WORKSPACE_ID, accountStore: MINE });
      const field = screen.getByRole("textbox", { name: "Title" });
      const button = screen.getByRole("button", { name: "Regenerate name" });

      await userEvent.click(button);
      await waitFor(() => {
        expect(field).toHaveValue(titleFromName(mineName));
      });

      await userEvent.clear(field);
      await userEvent.type(field, "Something else");
      await userEvent.click(screen.getByRole("radio", { name: /^My local designs/ }));
      await userEvent.click(button);
      await waitFor(() => {
        expect(field).toHaveValue(titleFromName(`${mineName}-2`));
      });
    });

    it("turns the dice once and fades the new name in", async () => {
      const animate = vi.spyOn(Element.prototype, "animate");
      await openDialog("dice-turn", { workspaceId: SHARED_WORKSPACE_ID, accountStore: undefined });
      const field = screen.getByRole("textbox", { name: "Title" });

      await userEvent.click(screen.getByRole("button", { name: "Regenerate name" }));

      await waitFor(() => {
        expect(animate).toHaveBeenCalledTimes(2);
      });
      const animated = animate.mock.contexts;
      expect(animated).toContain(field);
      expect(animated.some((element) => element instanceof SVGSVGElement)).toBe(true);
    });

    it("moves nothing when the person asks for reduced motion", async () => {
      const readMedia = window.matchMedia.bind(window);
      vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
        ...readMedia(query),
        matches: query === REDUCED_MOTION_QUERY,
      }));
      const animate = vi.spyOn(Element.prototype, "animate");
      await openDialog("dice-still", { workspaceId: SHARED_WORKSPACE_ID, accountStore: undefined });
      const field = screen.getByRole("textbox", { name: "Title" });
      const before = (field as HTMLInputElement).value;

      await userEvent.click(screen.getByRole("button", { name: "Regenerate name" }));

      await waitFor(() => {
        expect(field).not.toHaveValue(before);
      });
      expect(animate).not.toHaveBeenCalled();
    });

    it("changes the draft only: Escape keeps the title that the design had", async () => {
      vi.spyOn(Math, "random").mockReturnValue(0.5);
      const { onOpenChange } = await openDialog("dice-two", {
        workspaceId: SHARED_WORKSPACE_ID,
        accountStore: undefined,
      });
      const field = screen.getByRole("textbox", { name: "Title" });

      await userEvent.click(screen.getByRole("button", { name: "Regenerate name" }));
      await waitFor(() => {
        expect(field).not.toHaveValue("dice-two");
      });
      await userEvent.keyboard("{Escape}");

      await waitFor(() => {
        expect(onOpenChange).toHaveBeenCalledWith(false);
      });
      expect(screen.getByLabelText("stored title")).toHaveTextContent("dice-two");
      expect(window.location.pathname).toBe("/designs/local/public/x");
    });
  });
});
